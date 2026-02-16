import { localToWorld, polygonBounds } from "./stage.js";

export class PhysicsEngine {
  constructor() {
    this.Matter = globalThis.Matter ?? null;
    this.enabled = Boolean(this.Matter);
    this.engine = this.enabled ? this.Matter.Engine.create() : null;
    this.world = this.engine?.world ?? null;
    this.nonCollidingGroup =
      this.enabled && this.Matter.Body?.nextGroup
        ? this.Matter.Body.nextGroup(true)
        : -1;
    this.bodyByPartId = new Map();
    this.constraintByConnectionId = new Map();
    this.pinConstraintByAnchorId = new Map();
    this.grabConstraint = null;
    this.signature = "";

    if (this.enabled) {
      this.world.gravity.x = 0;
      this.world.gravity.y = 0;
      this.engine.positionIterations = 12;
      this.engine.velocityIterations = 10;
      this.engine.constraintIterations = 12;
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
    this.applyVelocityConstraints(puppet, deltaSeconds);
    this.applyAnchorCorrections(puppet);
    this.syncPuppetFromBodies(puppet);
  }

  relax(puppet, options = {}) {
    if (!this.ensureSync(puppet)) return false;
    const iterations = clampInt(options.iterations ?? 24, 1, 240);
    const timestepMs = 1000 / 120;

    this.world.gravity.x = 0;
    this.world.gravity.y = 0;

    for (let i = 0; i < iterations; i += 1) {
      this.syncConstraintPropertiesFromPuppet(puppet);
      this.Matter.Engine.update(this.engine, timestepMs);
      this.applyJointLimits(puppet);
      this.applyVelocityConstraints(
        {
          ...puppet,
          settings: {
            ...puppet.settings,
            angularDrag: Math.max(0.35, puppet.settings.angularDrag ?? 0),
          },
        },
        1 / 120
      );
      this.applyAnchorCorrections(puppet);

      for (const body of this.bodyByPartId.values()) {
        if (!body || body.isStatic) continue;
        this.Matter.Body.setVelocity(body, {
          x: body.velocity.x * 0.78,
          y: body.velocity.y * 0.78,
        });
        this.Matter.Body.setAngularVelocity(body, body.angularVelocity * 0.72);
      }
    }

    this.syncPuppetFromBodies(puppet);
    this.pushTransformsFromPuppet(puppet);
    return true;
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

    this.syncConstraintPropertiesFromPuppet(puppet, { resetImplicitPins: true });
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

  startGrab(puppet, partId, worldPoint) {
    if (!this.ensureSync(puppet)) return false;
    this.endGrab();

    const body = this.bodyByPartId.get(partId);
    if (!body || body.isStatic) return false;

    this.grabConstraint = this.Matter.Constraint.create({
      bodyA: body,
      pointA: worldToBodyLocal(body, worldPoint),
      pointB: { x: worldPoint.x, y: worldPoint.y },
      length: 0,
      stiffness: 0.22,
      damping: 0.2,
      label: "grab",
    });
    this.Matter.World.add(this.world, this.grabConstraint);
    return true;
  }

  updateGrabTarget(worldPoint) {
    if (!this.grabConstraint) return;
    this.grabConstraint.pointB = { x: worldPoint.x, y: worldPoint.y };
  }

  endGrab() {
    if (!this.grabConstraint) return;
    if (this.world) {
      this.Matter.Composite.remove(this.world, this.grabConstraint, true);
    }
    this.grabConstraint = null;
  }

  invalidate() {
    this.endGrab();
    this.signature = "";
  }

  rebuildFromPuppet(puppet) {
    const world = this.world;
    this.endGrab();
    this.Matter.Composite.clear(world, false, true);
    this.bodyByPartId.clear();
    this.constraintByConnectionId.clear();
    this.pinConstraintByAnchorId.clear();

    for (const part of puppet.parts) {
      const body = this.createBodyForPart(part, puppet.settings);
      if (!body) continue;
      this.bodyByPartId.set(part.id, body);
      this.Matter.World.add(world, body);
    }

    const connectedAnchors = buildConnectedAnchorSet(puppet);
    for (const part of puppet.parts) {
      for (const anchor of part.anchors ?? []) {
        const pinConstraint = this.createPinConstraintForAnchor(
          part,
          anchor,
          connectedAnchors
        );
        if (!pinConstraint) continue;
        this.pinConstraintByAnchorId.set(anchor.id, pinConstraint);
        this.Matter.World.add(world, pinConstraint);
      }
    }

    for (const connection of puppet.connections) {
      const constraint = this.createConstraintForConnection(connection, puppet);
      if (!constraint) continue;
      this.constraintByConnectionId.set(connection.id, constraint);
      this.Matter.World.add(world, constraint);
    }
  }

  createBodyForPart(part, settings = {}) {
    const Matter = this.Matter;
    const allowPartOverlap = settings.allowPartOverlap !== false;
    const globalAirDrag = clamp(settings.airDrag ?? 0.06, 0, 1);
    const options = {
      friction: part.physics.friction ?? 0.08,
      restitution: part.physics.restitution ?? 0.2,
      frictionAir: clamp(part.physics.airDrag ?? globalAirDrag, 0, 1),
      isStatic: Boolean(part.physics.isStatic),
      label: part.id,
      collisionFilter: {
        group: allowPartOverlap ? this.nonCollidingGroup : 0,
      },
    };

    const scaledPoints = part.shape.points.map((point) => ({
      x: point.x * (part.transform.scaleX ?? 1),
      y: point.y * (part.transform.scaleY ?? 1),
    }));
    const bounds = polygonBounds(scaledPoints);
    const width = Math.max(12, bounds.maxX - bounds.minX);
    const height = Math.max(12, bounds.maxY - bounds.minY);

    const body = Matter.Bodies.rectangle(
      part.transform.x,
      part.transform.y,
      width,
      height,
      options
    );
    if (!body) return null;

    if (Number.isFinite(part.transform.rotation)) {
      Matter.Body.setAngle(body, part.transform.rotation);
    }

    if (!body.isStatic) {
      const density = Number(part.physics.density);
      if (Number.isFinite(density) && density > 0) {
        Matter.Body.setDensity(body, density);
      } else {
        const desiredMass = Math.max(0.0001, part.physics.mass ?? 1);
        Matter.Body.setMass(body, desiredMass);
      }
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

    const anchorA = getAnchorBodyLocal(bodyA, partA, connection.a.anchorId);
    const anchorB = getAnchorBodyLocal(bodyB, partB, connection.b.anchorId);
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

  createPinConstraintForAnchor(part, anchor, connectedAnchors) {
    const body = this.bodyByPartId.get(part.id);
    if (!body) return null;

    const pointA = getAnchorBodyLocal(body, part, anchor.id);
    const explicitPin = hasExplicitPinWorld(anchor);
    const active = shouldPinAnchor(part, anchor, connectedAnchors);
    const pointB = explicitPin
      ? { x: anchor.pin.x, y: anchor.pin.y }
      : localToWorld(part, anchor);

    return this.Matter.Constraint.create({
      bodyA: body,
      pointA,
      pointB,
      length: 0,
      stiffness: active ? anchor.pinStiffness ?? 0.5 : 0,
      damping: active ? anchor.pinDamping ?? 0.36 : 0,
      label: `pin:${anchor.id}`,
      plugin: {
        anchorId: anchor.id,
        partId: part.id,
        active,
      },
    });
  }

  syncBodyPropertiesFromPuppet(puppet) {
    const allowPartOverlap = puppet.settings.allowPartOverlap !== false;
    const globalAirDrag = clamp(puppet.settings.airDrag ?? 0.06, 0, 1);

    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body) continue;
      body.friction = part.physics.friction ?? 0.08;
      body.restitution = part.physics.restitution ?? 0.2;
      body.frictionAir = clamp(part.physics.airDrag ?? globalAirDrag, 0, 1);
      body.collisionFilter.group = allowPartOverlap ? this.nonCollidingGroup : 0;
      if (!body.isStatic) {
        const density = Number(part.physics.density);
        if (Number.isFinite(density) && density > 0) {
          this.Matter.Body.setDensity(body, density);
        } else {
          this.Matter.Body.setMass(body, Math.max(0.0001, part.physics.mass ?? 1));
        }
      }
    }
  }

  syncConstraintPropertiesFromPuppet(puppet, options = {}) {
    const resetImplicitPins = Boolean(options.resetImplicitPins);
    const connectedAnchors = buildConnectedAnchorSet(puppet);

    for (const connection of puppet.connections) {
      const constraint = this.constraintByConnectionId.get(connection.id);
      if (!constraint) continue;

      const partA = puppet.getPartById(connection.a.partId);
      const partB = puppet.getPartById(connection.b.partId);
      const anchorA = partA?.anchors.find((anchor) => anchor.id === connection.a.anchorId);
      const anchorB = partB?.anchors.find((anchor) => anchor.id === connection.b.anchorId);
      const bodyA = this.bodyByPartId.get(connection.a.partId);
      const bodyB = this.bodyByPartId.get(connection.b.partId);

      if (anchorA && partA && bodyA) {
        constraint.pointA = getAnchorBodyLocal(bodyA, partA, anchorA.id);
      }
      if (anchorB && partB && bodyB) {
        constraint.pointB = getAnchorBodyLocal(bodyB, partB, anchorB.id);
      }

      if (connection.kind === "spring") {
        constraint.length = connection.config.restLength ?? 90;
      } else {
        constraint.length = connection.config.length ?? 0;
      }
      constraint.stiffness = connection.config.stiffness ?? constraint.stiffness;
      constraint.damping = connection.config.damping ?? constraint.damping;
    }

    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body) continue;

      for (const anchor of part.anchors ?? []) {
        const pinConstraint = this.pinConstraintByAnchorId.get(anchor.id);
        if (!pinConstraint) continue;

        const active = shouldPinAnchor(part, anchor, connectedAnchors);
        const explicitPin = hasExplicitPinWorld(anchor);

        pinConstraint.pointA = getAnchorBodyLocal(body, part, anchor.id);
        if (active) {
          pinConstraint.stiffness = anchor.pinStiffness ?? 0.5;
          pinConstraint.damping = anchor.pinDamping ?? 0.36;
        } else {
          pinConstraint.stiffness = 0;
          pinConstraint.damping = 0;
        }

        if (explicitPin) {
          pinConstraint.pointB = { x: anchor.pin.x, y: anchor.pin.y };
        } else if (active && (resetImplicitPins || pinConstraint.plugin?.active === false)) {
          pinConstraint.pointB = localToWorld(part, anchor);
        }

        pinConstraint.plugin = {
          ...(pinConstraint.plugin ?? {}),
          active,
        };
      }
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
        const correction = (clamped - relative) * 0.45;
        this.Matter.Body.setAngle(bodyB, bodyB.angle + correction);
        this.Matter.Body.setAngularVelocity(bodyB, bodyB.angularVelocity * 0.55);
      }
    }
  }

  applyVelocityConstraints(puppet, deltaSeconds) {
    const angularDrag = clamp(puppet.settings.angularDrag ?? 0.12, 0, 1);
    const maxLinearSpeed = Math.max(0, puppet.settings.maxLinearSpeed ?? 950);
    const maxAngularSpeed = Math.max(0, puppet.settings.maxAngularSpeed ?? 3.4);
    const angularMultiplier = Math.exp(-angularDrag * Math.max(0, deltaSeconds) * 60);

    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body || body.isStatic) continue;

      if (angularDrag > 0) {
        this.Matter.Body.setAngularVelocity(body, body.angularVelocity * angularMultiplier);
      }

      if (maxLinearSpeed > 0) {
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        if (Number.isFinite(speed) && speed > maxLinearSpeed) {
          const ratio = maxLinearSpeed / speed;
          this.Matter.Body.setVelocity(body, {
            x: body.velocity.x * ratio,
            y: body.velocity.y * ratio,
          });
        }
      }

      if (maxAngularSpeed > 0 && Math.abs(body.angularVelocity) > maxAngularSpeed) {
        this.Matter.Body.setAngularVelocity(
          body,
          Math.sign(body.angularVelocity) * maxAngularSpeed
        );
      }
    }
  }

  applyAnchorCorrections(puppet) {
    const connectedAnchors = buildConnectedAnchorSet(puppet);

    for (const part of puppet.parts) {
      const body = this.bodyByPartId.get(part.id);
      if (!body || body.isStatic) continue;

      let sumDx = 0;
      let sumDy = 0;
      let correctionCount = 0;
      for (const anchor of part.anchors ?? []) {
        if (!shouldPinAnchor(part, anchor, connectedAnchors)) continue;
        const pinConstraint = this.pinConstraintByAnchorId.get(anchor.id);
        if (!pinConstraint?.pointB) continue;

        const scaleX = part.transform.scaleX ?? 1;
        const scaleY = part.transform.scaleY ?? 1;
        const cos = Math.cos(body.angle);
        const sin = Math.sin(body.angle);
        const currentWorld = {
          x: body.position.x + (anchor.x ?? 0) * scaleX * cos - (anchor.y ?? 0) * scaleY * sin,
          y: body.position.y + (anchor.x ?? 0) * scaleX * sin + (anchor.y ?? 0) * scaleY * cos,
        };
        const targetWorld = hasExplicitPinWorld(anchor)
          ? { x: anchor.pin.x, y: anchor.pin.y }
          : pinConstraint.pointB;

        const dx = targetWorld.x - currentWorld.x;
        const dy = targetWorld.y - currentWorld.y;
        if (Math.hypot(dx, dy) < 0.0001) continue;
        sumDx += dx;
        sumDy += dy;
        correctionCount += 1;
      }

      if (!correctionCount) continue;
      const avgDx = sumDx / correctionCount;
      const avgDy = sumDy / correctionCount;
      const magnitude = Math.hypot(avgDx, avgDy);
      const maxStep = 14;
      const ratio = magnitude > maxStep ? maxStep / magnitude : 1;

      this.Matter.Body.setPosition(body, {
        x: body.position.x + avgDx * ratio * 0.72,
        y: body.position.y + avgDy * ratio * 0.72,
      });
      this.Matter.Body.setVelocity(body, {
        x: body.velocity.x * 0.84,
        y: body.velocity.y * 0.84,
      });
      this.Matter.Body.setAngularVelocity(body, body.angularVelocity * 0.82);
    }
  }

  setAllVelocitiesToZero() {
    for (const body of this.bodyByPartId.values()) {
      if (!body || body.isStatic) continue;
      this.Matter.Body.setVelocity(body, { x: 0, y: 0 });
      this.Matter.Body.setAngularVelocity(body, 0);
    }
  }

  captureAnchorWorldPoint(puppet, partId, anchorId) {
    const part = puppet.getPartById(partId);
    const body = this.bodyByPartId.get(partId);
    if (!part || !body) return null;
    const anchor = part.anchors?.find((entry) => entry.id === anchorId);
    if (!anchor) return null;
    const pointA = getAnchorBodyLocal(body, part, anchor.id);
    return {
      x: body.position.x + pointA.x * Math.cos(body.angle) - pointA.y * Math.sin(body.angle),
      y: body.position.y + pointA.x * Math.sin(body.angle) + pointA.y * Math.cos(body.angle),
    };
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
      .map(
        (part) =>
          `${part.id}:${part.shape.type}:${part.shape.points.length}:${part.anchors.length}`
      )
      .join("|");
    const connectionSignature = puppet.connections
      .map(
        (connection) =>
          `${connection.id}:${connection.kind}:${connection.a.anchorId}:${connection.b.anchorId}`
      )
      .join("|");
    return `${partSignature}#${connectionSignature}`;
  }
}

function getAnchorBodyLocal(body, part, anchorId) {
  const anchor = part?.anchors?.find((entry) => entry.id === anchorId);
  if (!anchor || !body) return { x: 0, y: 0 };
  return worldToBodyLocal(body, localToWorld(part, anchor));
}

function worldToBodyLocal(body, worldPoint) {
  const dx = worldPoint.x - body.position.x;
  const dy = worldPoint.y - body.position.y;
  const cos = Math.cos(-body.angle);
  const sin = Math.sin(-body.angle);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

function hasExplicitPinWorld(anchor) {
  return Number.isFinite(anchor?.pin?.x) && Number.isFinite(anchor?.pin?.y);
}

function buildConnectedAnchorSet(puppet) {
  const set = new Set();
  for (const connection of puppet.connections ?? []) {
    if (connection?.a?.partId && connection?.a?.anchorId) {
      set.add(anchorKey(connection.a.partId, connection.a.anchorId));
    }
    if (connection?.b?.partId && connection?.b?.anchorId) {
      set.add(anchorKey(connection.b.partId, connection.b.anchorId));
    }
  }
  return set;
}

function shouldPinAnchor(part, anchor, connectedAnchors) {
  if (!anchor || anchor.pinned === false) return false;
  if (hasExplicitPinWorld(anchor)) return true;
  return !connectedAnchors.has(anchorKey(part.id, anchor.id));
}

function anchorKey(partId, anchorId) {
  return `${partId}:${anchorId}`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}
