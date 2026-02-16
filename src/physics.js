import { polygonBounds } from "./stage.js";

export class PhysicsEngine {
  constructor() {
    this.Matter = globalThis.Matter ?? null;
    this.enabled = Boolean(this.Matter);
    this.engine = this.enabled ? this.Matter.Engine.create() : null;
    this.world = this.engine?.world ?? null;
    this.bodyByPartId = new Map();
    this.constraintByConnectionId = new Map();
    this.signature = "";

    if (this.enabled) {
      this.world.gravity.x = 0;
      this.world.gravity.y = 0;
      this.engine.positionIterations = 10;
      this.engine.velocityIterations = 8;
      this.engine.constraintIterations = 6;
    }
  }

  ensureSync(puppet) {
    if (!this.enabled) return false;
    const nextSignature = this.computeSignature(puppet);
    if (nextSignature !== this.signature) {
      this.rebuildFromPuppet(puppet);
      this.signature = nextSignature;
    } else {
      this.syncBodyPropertiesFromPuppet(puppet);
      this.syncConstraintPropertiesFromPuppet(puppet);
    }
    return true;
  }

  step(puppet, deltaSeconds) {
    if (!this.ensureSync(puppet)) return;

    this.world.gravity.x = puppet.settings.gravityEnabled
      ? puppet.settings.gravity?.x ?? 0
      : 0;
    this.world.gravity.y = puppet.settings.gravityEnabled
      ? puppet.settings.gravity?.y ?? 0
      : 0;

    this.Matter.Engine.update(this.engine, Math.max(1, deltaSeconds * 1000));
    this.applyJointLimits(puppet);
    this.syncPuppetFromBodies(puppet);
  }

  pushTransformsFromPuppet(puppet) {
    if (!this.ensureSync(puppet)) return;
    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body) continue;
      this.Matter.Body.setPosition(body, {
        x: part.transform.x,
        y: part.transform.y,
      });
      this.Matter.Body.setAngle(body, part.transform.rotation ?? 0);
      this.Matter.Body.setVelocity(body, { x: 0, y: 0 });
      this.Matter.Body.setAngularVelocity(body, 0);
    }
  }

  applyPartTargetOverride(partId, prop, value) {
    if (!this.enabled) return;
    const body = this.bodyByPartId.get(partId);
    if (!body) return;

    if (prop === "transform.x") {
      this.Matter.Body.setPosition(body, { x: value, y: body.position.y });
      return;
    }
    if (prop === "transform.y") {
      this.Matter.Body.setPosition(body, { x: body.position.x, y: value });
      return;
    }
    if (prop === "transform.rotation") {
      this.Matter.Body.setAngle(body, value);
    }
  }

  invalidate() {
    this.signature = "";
  }

  rebuildFromPuppet(puppet) {
    const world = this.world;
    this.Matter.Composite.clear(world, false, true);
    this.bodyByPartId.clear();
    this.constraintByConnectionId.clear();

    for (const part of puppet.parts) {
      const body = this.createBodyForPart(part);
      if (!body) continue;
      this.bodyByPartId.set(part.id, body);
      this.Matter.World.add(world, body);
    }

    for (const connection of puppet.connections) {
      const constraint = this.createConstraintForConnection(connection, puppet);
      if (!constraint) continue;
      this.constraintByConnectionId.set(connection.id, constraint);
      this.Matter.World.add(world, constraint);
    }
  }

  createBodyForPart(part) {
    const Matter = this.Matter;
    const options = {
      friction: part.physics.friction ?? 0.08,
      restitution: part.physics.restitution ?? 0.2,
      isStatic: Boolean(part.physics.isStatic),
      label: part.id,
    };

    let body = null;
    if (part.shape.type === "polygon" && part.shape.points.length >= 3) {
      const scaledPoints = part.shape.points.map((point) => ({
        x: point.x * (part.transform.scaleX ?? 1),
        y: point.y * (part.transform.scaleY ?? 1),
      }));
      const fromVertices = Matter.Bodies.fromVertices(
        part.transform.x,
        part.transform.y,
        [scaledPoints],
        options,
        true
      );
      body = Array.isArray(fromVertices) ? fromVertices[0] : fromVertices;

      if (!body || !Number.isFinite(body.position?.x) || !Number.isFinite(body.position?.y)) {
        const bounds = polygonBounds(scaledPoints);
        body = Matter.Bodies.rectangle(
          part.transform.x,
          part.transform.y,
          Math.max(12, bounds.maxX - bounds.minX),
          Math.max(12, bounds.maxY - bounds.minY),
          options
        );
      }
    } else {
      const scaledPoints = part.shape.points.map((point) => ({
        x: point.x * (part.transform.scaleX ?? 1),
        y: point.y * (part.transform.scaleY ?? 1),
      }));
      const bounds = polygonBounds(scaledPoints);
      const width = Math.max(12, bounds.maxX - bounds.minX);
      const height = Math.max(12, bounds.maxY - bounds.minY);
      body = Matter.Bodies.rectangle(
        part.transform.x,
        part.transform.y,
        width,
        height,
        options
      );
    }

    if (!body) return null;

    if (Number.isFinite(part.transform.rotation)) {
      Matter.Body.setAngle(body, part.transform.rotation);
    }

    const desiredMass = Math.max(0.0001, part.physics.mass ?? 1);
    if (!body.isStatic) {
      Matter.Body.setMass(body, desiredMass);
    }
    body.plugin.partId = part.id;
    return body;
  }

  createConstraintForConnection(connection, puppet) {
    const Matter = this.Matter;
    const partA = puppet.getPartById(connection.a.partId);
    const partB = puppet.getPartById(connection.b.partId);
    if (!partA || !partB) return null;

    const bodyA = this.bodyByPartId.get(partA.id);
    const bodyB = this.bodyByPartId.get(partB.id);
    if (!bodyA || !bodyB) return null;

    const anchorA = getAnchorLocal(partA, connection.a.anchorId);
    const anchorB = getAnchorLocal(partB, connection.b.anchorId);
    const config = connection.config ?? {};

    if (connection.kind === "spring") {
      return Matter.Constraint.create({
        bodyA,
        bodyB,
        pointA: anchorA,
        pointB: anchorB,
        length: config.restLength ?? 90,
        stiffness: config.stiffness ?? 0.2,
        damping: config.damping ?? 0.1,
        label: connection.id,
      });
    }

    return Matter.Constraint.create({
      bodyA,
      bodyB,
      pointA: anchorA,
      pointB: anchorB,
      length: config.length ?? 0,
      stiffness: config.stiffness ?? 0.95,
      damping: config.damping ?? 0.05,
      label: connection.id,
    });
  }

  syncBodyPropertiesFromPuppet(puppet) {
    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body) continue;
      body.friction = part.physics.friction ?? 0.08;
      body.restitution = part.physics.restitution ?? 0.2;
      if (!body.isStatic) {
        this.Matter.Body.setMass(body, Math.max(0.0001, part.physics.mass ?? 1));
      }
    }
  }

  syncConstraintPropertiesFromPuppet(puppet) {
    for (const connection of puppet.connections) {
      const constraint = this.constraintByConnectionId.get(connection.id);
      if (!constraint) continue;

      const partA = puppet.getPartById(connection.a.partId);
      const partB = puppet.getPartById(connection.b.partId);
      const anchorA = partA?.anchors.find((anchor) => anchor.id === connection.a.anchorId);
      const anchorB = partB?.anchors.find((anchor) => anchor.id === connection.b.anchorId);
      if (anchorA) {
        constraint.pointA = {
          x: anchorA.x * (partA.transform.scaleX ?? 1),
          y: anchorA.y * (partA.transform.scaleY ?? 1),
        };
      }
      if (anchorB) {
        constraint.pointB = {
          x: anchorB.x * (partB.transform.scaleX ?? 1),
          y: anchorB.y * (partB.transform.scaleY ?? 1),
        };
      }

      if (connection.kind === "spring") {
        constraint.length = connection.config.restLength ?? 90;
      } else {
        constraint.length = connection.config.length ?? 0;
      }
      constraint.stiffness = connection.config.stiffness ?? constraint.stiffness;
      constraint.damping = connection.config.damping ?? constraint.damping;
    }
  }

  applyJointLimits(puppet) {
    for (const connection of puppet.connections) {
      if (connection.kind !== "joint") continue;
      const bodyA = this.bodyByPartId.get(connection.a.partId);
      const bodyB = this.bodyByPartId.get(connection.b.partId);
      if (!bodyA || !bodyB) continue;
      const min = connection.config.minAngle;
      const max = connection.config.maxAngle;
      if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
      const relative = bodyB.angle - bodyA.angle;
      const clamped = clamp(relative, min, max);
      if (clamped !== relative) {
        this.Matter.Body.setAngle(bodyB, bodyA.angle + clamped);
        this.Matter.Body.setAngularVelocity(bodyB, 0);
      }
    }
  }

  syncPuppetFromBodies(puppet) {
    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body) continue;
      part.transform.x = body.position.x;
      part.transform.y = body.position.y;
      part.transform.rotation = body.angle;
    }
  }

  computeSignature(puppet) {
    const partSignature = puppet.parts
      .map((part) => `${part.id}:${part.shape.type}:${part.shape.points.length}:${part.anchors.length}`)
      .join("|");
    const connectionSignature = puppet.connections
      .map((connection) => `${connection.id}:${connection.kind}:${connection.a.anchorId}:${connection.b.anchorId}`)
      .join("|");
    return `${partSignature}#${connectionSignature}`;
  }
}

function getAnchorLocal(part, anchorId) {
  const match = part.anchors.find((anchor) => anchor.id === anchorId);
  if (match) {
    return {
      x: match.x * (part.transform.scaleX ?? 1),
      y: match.y * (part.transform.scaleY ?? 1),
    };
  }
  return { x: 0, y: 0 };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
