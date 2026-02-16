import { TARGET_PROPERTY_OPTIONS } from "./model.js";

export class UIController {
  constructor(callbacks, options) {
    this.callbacks = callbacks;
    this.options = options;
    this.featureHitMap = [];

    this.modeButtons = [...document.querySelectorAll("[data-mode]")];
    this.toolButtons = [...document.querySelectorAll("[data-tool]")];

    this.statusText = document.getElementById("status-text");
    this.undoButton = document.getElementById("undo-action");
    this.redoButton = document.getElementById("redo-action");
    this.newButton = document.getElementById("new-puppet");
    this.exampleButton = document.getElementById("load-example");
    this.saveButton = document.getElementById("save-puppet");
    this.loadButton = document.getElementById("load-puppet");
    this.loadInput = document.getElementById("load-input");

    this.togglePhysics = document.getElementById("toggle-physics");
    this.toggleGravity = document.getElementById("toggle-gravity");
    this.toggleMappings = document.getElementById("toggle-mappings");
    this.toggleOverlap = document.getElementById("toggle-overlap");
    this.runtimeAirDrag = document.getElementById("runtime-air-drag");
    this.runtimeAngularDrag = document.getElementById("runtime-angular-drag");
    this.runtimeMaxLinearSpeed = document.getElementById("runtime-max-linear-speed");
    this.runtimeMaxAngularSpeed = document.getElementById("runtime-max-angular-speed");
    this.pauseSimulation = document.getElementById("pause-simulation");
    this.resetSimulation = document.getElementById("reset-simulation");
    this.relaxIterations = document.getElementById("relax-iterations");
    this.relaxSimulation = document.getElementById("relax-simulation");

    this.selectedMeta = document.getElementById("selected-meta");
    this.partName = document.getElementById("part-name");
    this.partFill = document.getElementById("part-fill");
    this.partStroke = document.getElementById("part-stroke");
    this.partDensity = document.getElementById("part-density");
    this.partMass = document.getElementById("part-mass");
    this.partFriction = document.getElementById("part-friction");
    this.partRestitution = document.getElementById("part-restitution");
    this.partAirDrag = document.getElementById("part-air-drag");
    this.partIsStatic = document.getElementById("part-is-static");

    this.selectedConnectionMeta = document.getElementById("selected-connection-meta");
    this.connectionKindReadonly = document.getElementById("connection-kind-readonly");
    this.connectionStiffness = document.getElementById("connection-stiffness");
    this.connectionDamping = document.getElementById("connection-damping");
    this.connectionLength = document.getElementById("connection-length");
    this.connectionMinAngle = document.getElementById("connection-min-angle");
    this.connectionMaxAngle = document.getElementById("connection-max-angle");
    this.connectionPreset = document.getElementById("connection-preset");
    this.connectionApplyPreset = document.getElementById("connection-apply-preset");
    this.connectionRecalcLength = document.getElementById("connection-recalc-length");

    this.connectionList = document.getElementById("connection-list");
    this.mappingList = document.getElementById("mapping-list");

    this.mediapipeCanvas = document.getElementById("mediapipe-template");

    this.mappingFlow = document.getElementById("mapping-flow");
    this.mappingStream = document.getElementById("mapping-stream");
    this.mappingOperator = document.getElementById("mapping-operator");
    this.mappingFeatureA = document.getElementById("mapping-feature-a");
    this.mappingFeatureB = document.getElementById("mapping-feature-b");
    this.mappingChannel = document.getElementById("mapping-channel");
    this.mappingTargetType = document.getElementById("mapping-target-type");
    this.mappingTargetItem = document.getElementById("mapping-target-item");
    this.mappingTargetProp = document.getElementById("mapping-target-prop");

    this.mappingInMin = document.getElementById("mapping-in-min");
    this.mappingInMax = document.getElementById("mapping-in-max");
    this.mappingOutMin = document.getElementById("mapping-out-min");
    this.mappingOutMax = document.getElementById("mapping-out-max");
    this.mappingSmooth = document.getElementById("mapping-smooth");
    this.mappingDeadzone = document.getElementById("mapping-deadzone");
    this.mappingCurve = document.getElementById("mapping-curve");
    this.mappingInvert = document.getElementById("mapping-invert");
    this.mappingPreview = document.getElementById("mapping-preview");

    this.learnSourceButton = document.getElementById("learn-source");
    this.addMappingButton = document.getElementById("add-mapping");
    this.openMappingModalButton = document.getElementById("open-mapping-modal");

    this.connectionDialog = document.getElementById("connection-dialog");
    this.connectionDialogId = document.getElementById("connection-dialog-id");
    this.connectionDialogKind = document.getElementById("connection-dialog-kind");
    this.connectionDialogMeta = document.getElementById("connection-dialog-meta");
    this.connectionDialogTitle = document.getElementById("connection-dialog-title");
    this.connectionDialogStiffness = document.getElementById("connection-dialog-stiffness");
    this.connectionDialogDamping = document.getElementById("connection-dialog-damping");
    this.connectionDialogLength = document.getElementById("connection-dialog-length");
    this.connectionDialogMinAngle = document.getElementById("connection-dialog-min-angle");
    this.connectionDialogMaxAngle = document.getElementById("connection-dialog-max-angle");
    this.connectionDialogSave = document.getElementById("connection-dialog-save");

    this.mappingDialog = document.getElementById("mapping-dialog");
    this.mappingDialogMeta = document.getElementById("mapping-dialog-meta");
    this.mappingDialogTargetId = document.getElementById("mapping-dialog-target-id");
    this.mappingDialogApply = document.getElementById("mapping-dialog-apply");

    this.populateOperators(options.mappingOperators ?? []);
    this.populateStreams(options.streams ?? []);
    this.populateTargetProps("part");
    this.populateFeatures(options.getFeaturesForStream(this.mappingStream.value));
    this.bindEvents();
  }

  bindEvents() {
    for (const button of this.modeButtons) {
      button.addEventListener("click", () => this.callbacks.onModeChange?.(button.dataset.mode));
    }

    for (const button of this.toolButtons) {
      button.addEventListener("click", () => this.callbacks.onToolChange?.(button.dataset.tool));
    }

    this.undoButton.addEventListener("click", () => this.callbacks.onUndo?.());
    this.redoButton.addEventListener("click", () => this.callbacks.onRedo?.());

    this.newButton.addEventListener("click", () => this.callbacks.onNewPuppet?.());
    this.exampleButton.addEventListener("click", () => this.callbacks.onLoadExample?.());
    this.saveButton.addEventListener("click", () => this.callbacks.onSavePuppet?.());
    this.loadButton.addEventListener("click", () => this.loadInput.click());
    this.loadInput.addEventListener("change", () => {
      const file = this.loadInput.files?.[0];
      if (file) this.callbacks.onLoadFile?.(file);
      this.loadInput.value = "";
    });

    this.togglePhysics.addEventListener("change", () => {
      this.callbacks.onRuntimeToggle?.("physicsEnabled", this.togglePhysics.checked);
    });
    this.toggleGravity.addEventListener("change", () => {
      this.callbacks.onRuntimeToggle?.("gravityEnabled", this.toggleGravity.checked);
    });
    this.toggleMappings.addEventListener("change", () => {
      this.callbacks.onRuntimeToggle?.("mappingsEnabled", this.toggleMappings.checked);
    });
    this.toggleOverlap.addEventListener("change", () => {
      this.callbacks.onRuntimeToggle?.("allowPartOverlap", this.toggleOverlap.checked);
    });
    const runtimeNumeric = [
      [this.runtimeAirDrag, "airDrag"],
      [this.runtimeAngularDrag, "angularDrag"],
      [this.runtimeMaxLinearSpeed, "maxLinearSpeed"],
      [this.runtimeMaxAngularSpeed, "maxAngularSpeed"],
    ];
    for (const [input, key] of runtimeNumeric) {
      const emit = () => this.callbacks.onRuntimeToggle?.(key, input.value);
      input.addEventListener("input", emit);
      input.addEventListener("change", emit);
    }
    this.resetSimulation.addEventListener("click", () => {
      this.callbacks.onResetSimulation?.();
    });
    this.pauseSimulation.addEventListener("click", () => {
      this.callbacks.onPauseSimulation?.();
    });
    this.relaxSimulation.addEventListener("click", () => {
      this.callbacks.onRelaxSimulation?.(Number(this.relaxIterations.value) || 24);
    });

    this.partName.addEventListener("input", () => {
      this.callbacks.onPartNameChange?.(this.partName.value);
    });
    this.partFill.addEventListener("input", () => {
      this.callbacks.onPartFillChange?.(this.partFill.value);
    });
    this.partStroke.addEventListener("input", () => {
      this.callbacks.onPartStrokeChange?.(this.partStroke.value);
    });
    const partPhysicsFields = [
      [this.partDensity, "density"],
      [this.partMass, "mass"],
      [this.partFriction, "friction"],
      [this.partRestitution, "restitution"],
      [this.partAirDrag, "airDrag"],
    ];
    for (const [input, key] of partPhysicsFields) {
      const emit = () => this.callbacks.onPartPhysicsChange?.(key, input.value);
      input.addEventListener("change", emit);
    }
    this.partIsStatic.addEventListener("change", () => {
      this.callbacks.onPartPhysicsChange?.("isStatic", this.partIsStatic.checked);
    });

    const connectionFields = [
      [this.connectionStiffness, "stiffness"],
      [this.connectionDamping, "damping"],
      [this.connectionLength, "length"],
      [this.connectionMinAngle, "minAngle"],
      [this.connectionMaxAngle, "maxAngle"],
    ];
    for (const [input, key] of connectionFields) {
      input.addEventListener("change", () =>
        this.callbacks.onConnectionPropertyChange?.(key, input.value)
      );
    }
    this.connectionApplyPreset.addEventListener("click", () => {
      this.callbacks.onConnectionPreset?.(this.connectionPreset.value);
    });
    this.connectionRecalcLength.addEventListener("click", () => {
      this.callbacks.onConnectionRecalcLength?.();
    });

    this.mappingStream.addEventListener("change", () => {
      this.callbacks.onMappingStreamChanged?.(this.mappingStream.value);
      this.emitMappingDraftChange();
    });

    this.mappingOperator.addEventListener("change", () => {
      this.emitMappingDraftChange();
    });

    this.mappingFlow.addEventListener("change", () => {
      this.emitMappingDraftChange();
    });

    this.mappingTargetType.addEventListener("change", () => {
      this.populateTargetProps(this.mappingTargetType.value);
      this.callbacks.onMappingTargetTypeChanged?.(this.mappingTargetType.value);
      this.emitMappingDraftChange();
    });

    this.mappingTargetItem.addEventListener("change", () => this.emitMappingDraftChange());
    this.mappingTargetProp.addEventListener("change", () => {
      this.callbacks.onMappingTargetPropChanged?.(this.mappingTargetProp.value);
      this.emitMappingDraftChange();
    });

    const mappingInputs = [
      this.mappingFeatureA,
      this.mappingFeatureB,
      this.mappingChannel,
      this.mappingInMin,
      this.mappingInMax,
      this.mappingOutMin,
      this.mappingOutMax,
      this.mappingSmooth,
      this.mappingDeadzone,
      this.mappingCurve,
      this.mappingInvert,
    ];
    for (const input of mappingInputs) {
      input.addEventListener("input", () => this.emitMappingDraftChange());
      input.addEventListener("change", () => this.emitMappingDraftChange());
    }

    this.addMappingButton.addEventListener("click", () => {
      this.callbacks.onAddMapping?.(this.readMappingDraft());
    });
    this.learnSourceButton.addEventListener("click", () => {
      this.callbacks.onLearnSource?.(this.readMappingDraft());
    });
    this.openMappingModalButton.addEventListener("click", () => {
      this.callbacks.onOpenMappingModal?.(this.readMappingDraft());
    });

    this.mediapipeCanvas.addEventListener("click", (event) => {
      const rect = this.mediapipeCanvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const normalized = {
        x: px / Math.max(1, rect.width),
        y: py / Math.max(1, rect.height),
      };
      this.callbacks.onTemplateClick?.(normalized, this.findTemplateFeatureAt(px, py));
    });

    this.connectionDialogSave.addEventListener("click", () => {
      this.callbacks.onConnectionModalSave?.(this.readConnectionDialog());
    });
    this.mappingDialogApply.addEventListener("click", () => {
      this.callbacks.onMappingModalApply?.(this.readMappingDraft());
    });
  }

  setMode(mode) {
    for (const button of this.modeButtons) {
      button.classList.toggle("is-active", button.dataset.mode === mode);
    }
  }

  setTool(tool) {
    for (const button of this.toolButtons) {
      button.classList.toggle("is-active", button.dataset.tool === tool);
    }
  }

  setRuntime(settings, mode) {
    this.togglePhysics.checked = Boolean(settings.physicsEnabled);
    this.toggleGravity.checked = Boolean(settings.gravityEnabled);
    this.toggleMappings.checked = Boolean(settings.mappingsEnabled);
    this.toggleOverlap.checked = Boolean(settings.allowPartOverlap);
    this.runtimeAirDrag.value = String(settings.airDrag ?? 0.06);
    this.runtimeAngularDrag.value = String(settings.angularDrag ?? 0.12);
    this.runtimeMaxLinearSpeed.value = String(settings.maxLinearSpeed ?? 950);
    this.runtimeMaxAngularSpeed.value = String(settings.maxAngularSpeed ?? 3.4);
    this.setPauseState(Boolean(settings.simPaused));

    const physicsLocked = !settings.physicsEnabled;
    this.toggleMappings.disabled = false;
    this.togglePhysics.disabled = false;
    this.toggleGravity.disabled = false;
    this.toggleOverlap.disabled = false;
    this.runtimeAirDrag.disabled = false;
    this.runtimeAngularDrag.disabled = false;
    this.runtimeMaxLinearSpeed.disabled = false;
    this.runtimeMaxAngularSpeed.disabled = false;
    this.pauseSimulation.disabled = physicsLocked;
    this.relaxIterations.disabled = physicsLocked;
    this.relaxSimulation.disabled = physicsLocked;
    this.resetSimulation.disabled = physicsLocked;
  }

  setPauseState(paused) {
    this.pauseSimulation.textContent = paused ? "Resume Sim" : "Pause Sim";
    this.pauseSimulation.classList.toggle("is-active", paused);
  }

  setSelectedMeta(text) {
    this.selectedMeta.textContent = text;
  }

  setHistoryState({ canUndo, canRedo }) {
    this.undoButton.disabled = !canUndo;
    this.redoButton.disabled = !canRedo;
  }

  setSelectedPart(part) {
    if (!part) {
      this.partName.value = "";
      this.partFill.value = "#f6d08a";
      this.partStroke.value = "#2a2b2e";
      this.partDensity.value = "";
      this.partMass.value = "";
      this.partFriction.value = "";
      this.partRestitution.value = "";
      this.partAirDrag.value = "";
      this.partIsStatic.checked = false;
      this.setPartPhysicsEnabled(false);
      return;
    }
    this.setPartPhysicsEnabled(true);
    this.partName.value = part.name;
    this.partFill.value = normalizeColor(part.visual.fill);
    this.partStroke.value = normalizeColor(part.visual.stroke);
    this.partDensity.value =
      Number.isFinite(part.physics.density) && part.physics.density > 0
        ? String(part.physics.density)
        : "";
    this.partMass.value = String(part.physics.mass ?? 1);
    this.partFriction.value = String(part.physics.friction ?? 0.08);
    this.partRestitution.value = String(part.physics.restitution ?? 0.2);
    this.partAirDrag.value =
      Number.isFinite(part.physics.airDrag) && part.physics.airDrag >= 0
        ? String(part.physics.airDrag)
        : "";
    this.partIsStatic.checked = Boolean(part.physics.isStatic);
  }

  setPartPhysicsEnabled(enabled) {
    const controls = [
      this.partName,
      this.partFill,
      this.partStroke,
      this.partDensity,
      this.partMass,
      this.partFriction,
      this.partRestitution,
      this.partAirDrag,
      this.partIsStatic,
    ];
    for (const control of controls) {
      control.disabled = !enabled;
    }
  }

  setSelectedConnection(connection) {
    if (!connection) {
      this.selectedConnectionMeta.textContent = "None selected";
      this.connectionKindReadonly.value = "-";
      this.connectionStiffness.value = "";
      this.connectionDamping.value = "";
      this.connectionLength.value = "";
      this.connectionMinAngle.value = "";
      this.connectionMaxAngle.value = "";
      this.connectionPreset.value = "custom";
      this.setConnectionControlsEnabled(false);
      return;
    }

    this.selectedConnectionMeta.textContent = `${connection.kind} ${connection.id}`;
    this.connectionKindReadonly.value = connection.kind;
    this.connectionStiffness.value = String(connection.config.stiffness ?? 0);
    this.connectionDamping.value = String(connection.config.damping ?? 0);
    this.connectionLength.value = String(
      connection.kind === "spring"
        ? connection.config.restLength ?? 0
        : connection.config.length ?? 0
    );
    this.connectionMinAngle.value = String(connection.config.minAngle ?? -Math.PI);
    this.connectionMaxAngle.value = String(connection.config.maxAngle ?? Math.PI);
    this.connectionPreset.value = "custom";
    this.setConnectionControlsEnabled(true, connection.kind);
  }

  setConnectionControlsEnabled(enabled, kind = "joint") {
    const controls = [
      this.connectionStiffness,
      this.connectionDamping,
      this.connectionLength,
      this.connectionMinAngle,
      this.connectionMaxAngle,
      this.connectionPreset,
      this.connectionApplyPreset,
      this.connectionRecalcLength,
    ];
    for (const control of controls) {
      control.disabled = !enabled;
    }
    const isSpring = enabled && kind === "spring";
    this.connectionMinAngle.disabled = !enabled || isSpring;
    this.connectionMaxAngle.disabled = !enabled || isSpring;
  }

  setStatus(text) {
    this.statusText.textContent = text;
  }

  populateOperators(operators) {
    this.mappingOperator.innerHTML = "";
    for (const operator of operators) {
      this.mappingOperator.append(newOption(operator, operator));
    }
  }

  populateStreams(streams) {
    this.mappingStream.innerHTML = "";
    for (const stream of streams) {
      this.mappingStream.append(newOption(stream, stream));
    }
  }

  populateFeatures(featureIds) {
    const first = this.mappingFeatureA.value;
    const second = this.mappingFeatureB.value;
    this.mappingFeatureA.innerHTML = "";
    this.mappingFeatureB.innerHTML = "";
    for (const featureId of featureIds) {
      this.mappingFeatureA.append(newOption(featureId, featureId));
      this.mappingFeatureB.append(newOption(featureId, featureId));
    }
    if (featureIds.includes(first)) this.mappingFeatureA.value = first;
    if (featureIds.includes(second)) this.mappingFeatureB.value = second;
  }

  populateTargetProps(targetType) {
    const options = TARGET_PROPERTY_OPTIONS[targetType] ?? [];
    const existing = this.mappingTargetProp.value;
    this.mappingTargetProp.innerHTML = "";
    for (const prop of options) {
      this.mappingTargetProp.append(newOption(prop, prop));
    }
    if (options.includes(existing)) this.mappingTargetProp.value = existing;
  }

  setTargetItems(items, selectedId) {
    const previous = this.mappingTargetItem.value;
    this.mappingTargetItem.innerHTML = "";
    for (const item of items) {
      this.mappingTargetItem.append(newOption(item.id, item.label));
    }
    const candidate = selectedId ?? previous;
    if (candidate && items.some((item) => item.id === candidate)) {
      this.mappingTargetItem.value = candidate;
    }
  }

  setConnections(connections) {
    this.connectionList.innerHTML = "";
    for (const connection of connections) {
      const item = document.createElement("li");

      const header = document.createElement("div");
      header.className = "mapping-item-row";
      header.textContent = `${connection.kind.toUpperCase()} ${connection.id}`;

      const actions = document.createElement("div");
      actions.className = "mapping-actions";

      const edit = document.createElement("button");
      edit.className = "chip";
      edit.textContent = "Edit";
      edit.addEventListener("click", () => this.callbacks.onEditConnection?.(connection.id));

      const remove = document.createElement("button");
      remove.className = "chip";
      remove.textContent = "Remove";
      remove.addEventListener("click", () =>
        this.callbacks.onRemoveConnection?.(connection.id)
      );

      actions.append(edit, remove);
      header.append(actions);
      item.append(header);
      this.connectionList.append(item);
    }
  }

  setMappings(mappings) {
    this.mappingList.innerHTML = "";
    for (const mapping of mappings) {
      const item = document.createElement("li");

      const header = document.createElement("div");
      header.className = "mapping-item-row";
      header.textContent = `${mapping.operator.kind}: ${mapping.source.featureIds.join(", ")}`;

      const actions = document.createElement("div");
      actions.className = "mapping-actions";

      const toggle = document.createElement("button");
      toggle.className = `chip ${mapping.enabled ? "is-active" : ""}`;
      toggle.textContent = mapping.enabled ? "On" : "Off";
      toggle.addEventListener("click", () =>
        this.callbacks.onToggleMapping?.(mapping.id, !mapping.enabled)
      );

      const remove = document.createElement("button");
      remove.className = "chip";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => this.callbacks.onRemoveMapping?.(mapping.id));

      actions.append(toggle, remove);
      header.append(actions);

      const body = document.createElement("div");
      body.textContent = `-> ${mapping.target.type}.${mapping.target.id ?? "global"}.${mapping.target.prop}`;
      item.append(header, body);
      this.mappingList.append(item);
    }
  }

  setMappingPreview(value) {
    this.mappingPreview.textContent = `Preview: ${Number(value).toFixed(4)}`;
  }

  setSecondFeatureEnabled(enabled) {
    this.mappingFeatureB.disabled = !enabled;
    const label = this.mappingFeatureB.closest("label");
    if (label) {
      label.style.opacity = enabled ? "1" : "0.55";
    }
  }

  readMappingDraft() {
    return {
      flow: this.mappingFlow.value,
      source: {
        device: "mediapipe",
        stream: this.mappingStream.value,
        featureIds: [this.mappingFeatureA.value, this.mappingFeatureB.value].filter(Boolean),
        channel: this.mappingChannel.value,
      },
      operator: {
        kind: this.mappingOperator.value,
        options: {},
      },
      target: {
        type: this.mappingTargetType.value,
        id: this.mappingTargetItem.value || null,
        prop: this.mappingTargetProp.value,
      },
      transform: {
        inMin: Number(this.mappingInMin.value),
        inMax: Number(this.mappingInMax.value),
        outMin: Number(this.mappingOutMin.value),
        outMax: Number(this.mappingOutMax.value),
        smooth: Number(this.mappingSmooth.value),
        deadzone: Number(this.mappingDeadzone.value),
        invert: this.mappingInvert.checked,
        curve: this.mappingCurve.value,
      },
      ui: {
        authoringFlow: this.mappingFlow.value,
      },
    };
  }

  applyMappingDraft(draft) {
    if (!draft) return;
    this.mappingFlow.value = draft.flow ?? draft.ui?.authoringFlow ?? "source-first";
    this.mappingStream.value = draft.source?.stream ?? this.mappingStream.value;
    this.mappingOperator.value = draft.operator?.kind ?? this.mappingOperator.value;
    if (draft.source?.featureIds?.[0]) this.mappingFeatureA.value = draft.source.featureIds[0];
    if (draft.source?.featureIds?.[1]) this.mappingFeatureB.value = draft.source.featureIds[1];
    this.mappingChannel.value = draft.source?.channel ?? this.mappingChannel.value;
    this.mappingTargetType.value = draft.target?.type ?? this.mappingTargetType.value;
    this.populateTargetProps(this.mappingTargetType.value);
    this.mappingTargetItem.value = draft.target?.id ?? this.mappingTargetItem.value;
    this.mappingTargetProp.value = draft.target?.prop ?? this.mappingTargetProp.value;
    this.mappingInMin.value = String(draft.transform?.inMin ?? -1);
    this.mappingInMax.value = String(draft.transform?.inMax ?? 1);
    this.mappingOutMin.value = String(draft.transform?.outMin ?? -1);
    this.mappingOutMax.value = String(draft.transform?.outMax ?? 1);
    this.mappingSmooth.value = String(draft.transform?.smooth ?? 0.2);
    this.mappingDeadzone.value = String(draft.transform?.deadzone ?? 0);
    this.mappingCurve.value = draft.transform?.curve ?? "linear";
    this.mappingInvert.checked = Boolean(draft.transform?.invert);
  }

  drawTemplate(frame, streams, selectedFeatureIds = []) {
    const canvas = this.mediapipeCanvas;
    const context = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(255,255,255,0.72)";
    context.fillRect(0, 0, width, height);

    this.featureHitMap = [];

    for (const stream of streams) {
      const links = this.options.links[stream] ?? [];
      context.strokeStyle = streamColor(stream, 0.55);
      context.lineWidth = 1.5;
      context.beginPath();
      for (const [a, b] of links) {
        const p1 = frame?.mediapipe?.[`${stream}.${a}`];
        const p2 = frame?.mediapipe?.[`${stream}.${b}`];
        if (!p1 || !p2) continue;
        context.moveTo(p1.x * width, p1.y * height);
        context.lineTo(p2.x * width, p2.y * height);
      }
      context.stroke();
    }

    for (const stream of streams) {
      const featureIds = this.options.getFeaturesForStream(stream);
      for (const featureId of featureIds) {
        const point = frame?.mediapipe?.[featureId];
        if (!point) continue;
        const x = point.x * width;
        const y = point.y * height;
        const selected = selectedFeatureIds.includes(featureId);
        const radius = selected ? 5 : 3.2;

        context.beginPath();
        context.fillStyle = selected ? "#247d6b" : streamColor(stream, 0.92);
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();

        this.featureHitMap.push({ featureId, x, y, radius: 9 });
      }
    }
  }

  findTemplateFeatureAt(x, y) {
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const hit of this.featureHitMap) {
      const distance = Math.hypot(hit.x - x, hit.y - y);
      if (distance < hit.radius && distance < bestDistance) {
        best = hit.featureId;
        bestDistance = distance;
      }
    }
    return best;
  }

  emitMappingDraftChange() {
    this.callbacks.onMappingDraftChange?.(this.readMappingDraft());
  }

  openConnectionDialog(connection, fromLabel, toLabel) {
    this.connectionDialogId.value = connection.id;
    this.connectionDialogKind.value = connection.kind;
    this.connectionDialogTitle.textContent = `${connection.kind.toUpperCase()} Config`;
    this.connectionDialogMeta.textContent = `${fromLabel} -> ${toLabel}`;
    this.connectionDialogStiffness.value = String(connection.config.stiffness ?? 0.2);
    this.connectionDialogDamping.value = String(connection.config.damping ?? 0.1);
    this.connectionDialogLength.value = String(
      connection.kind === "spring"
        ? connection.config.restLength ?? 90
        : connection.config.length ?? 0
    );
    this.connectionDialogMinAngle.value = String(connection.config.minAngle ?? -Math.PI);
    this.connectionDialogMaxAngle.value = String(connection.config.maxAngle ?? Math.PI);
    this.connectionDialog.showModal();
  }

  readConnectionDialog() {
    const kind = this.connectionDialogKind.value;
    return {
      id: this.connectionDialogId.value,
      kind,
      config: {
        stiffness: Number(this.connectionDialogStiffness.value),
        damping: Number(this.connectionDialogDamping.value),
        restLength: Number(this.connectionDialogLength.value),
        length: Number(this.connectionDialogLength.value),
        minAngle: Number(this.connectionDialogMinAngle.value),
        maxAngle: Number(this.connectionDialogMaxAngle.value),
      },
    };
  }

  closeConnectionDialog() {
    if (this.connectionDialog.open) this.connectionDialog.close();
  }

  openMappingDialog(targetLabel) {
    this.mappingDialogMeta.textContent = `Target-first mapping to ${targetLabel}`;
    this.mappingDialog.showModal();
  }

  closeMappingDialog() {
    if (this.mappingDialog.open) this.mappingDialog.close();
  }
}

function newOption(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function normalizeColor(color) {
  if (typeof color !== "string") return "#f6d08a";
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return "#f6d08a";
}

function streamColor(stream, alpha) {
  if (stream === "pose") return `rgba(71, 116, 208, ${alpha})`;
  if (stream === "leftHand") return `rgba(222, 88, 82, ${alpha})`;
  if (stream === "rightHand") return `rgba(239, 166, 63, ${alpha})`;
  return `rgba(74, 167, 104, ${alpha})`;
}
