export class UIController {
  constructor(callbacks, mappingOperators, streamOptions, getFeaturesForStream) {
    this.callbacks = callbacks;
    this.getFeaturesForStream = getFeaturesForStream;

    this.modeButtons = [...document.querySelectorAll("[data-mode]")];
    this.toolButtons = [...document.querySelectorAll("[data-tool]")];
    this.statusText = document.getElementById("status-text");
    this.newButton = document.getElementById("new-puppet");
    this.saveButton = document.getElementById("save-puppet");
    this.loadButton = document.getElementById("load-puppet");
    this.loadInput = document.getElementById("load-input");

    this.togglePhysics = document.getElementById("toggle-physics");
    this.toggleGravity = document.getElementById("toggle-gravity");
    this.toggleMappings = document.getElementById("toggle-mappings");

    this.selectedMeta = document.getElementById("selected-meta");
    this.partName = document.getElementById("part-name");
    this.partFill = document.getElementById("part-fill");

    this.mappingFlow = document.getElementById("mapping-flow");
    this.mappingStream = document.getElementById("mapping-stream");
    this.mappingFeature = document.getElementById("mapping-feature");
    this.mappingOperator = document.getElementById("mapping-operator");
    this.mappingTargetPart = document.getElementById("mapping-target-part");
    this.mappingTargetProp = document.getElementById("mapping-target-prop");
    this.mappingList = document.getElementById("mapping-list");
    this.addMappingButton = document.getElementById("add-mapping");

    this.populateOperators(mappingOperators);
    this.populateStreams(streamOptions);
    this.populateFeatures(this.mappingStream.value);
    this.bindEvents();
  }

  bindEvents() {
    for (const button of this.modeButtons) {
      button.addEventListener("click", () => {
        this.callbacks.onModeChange?.(button.dataset.mode);
      });
    }

    for (const button of this.toolButtons) {
      button.addEventListener("click", () => {
        this.callbacks.onToolChange?.(button.dataset.tool);
      });
    }

    this.newButton.addEventListener("click", () => this.callbacks.onNewPuppet?.());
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

    this.partName.addEventListener("input", () => {
      this.callbacks.onPartNameChange?.(this.partName.value);
    });
    this.partFill.addEventListener("input", () => {
      this.callbacks.onPartFillChange?.(this.partFill.value);
    });

    this.mappingStream.addEventListener("change", () => {
      this.populateFeatures(this.mappingStream.value);
    });

    this.addMappingButton.addEventListener("click", () => {
      this.callbacks.onAddMapping?.(this.readMappingForm());
    });
  }

  populateOperators(operators) {
    this.mappingOperator.innerHTML = "";
    for (const operator of operators) {
      const option = document.createElement("option");
      option.value = operator;
      option.textContent = operator;
      this.mappingOperator.append(option);
    }
  }

  populateStreams(streamOptions) {
    this.mappingStream.innerHTML = "";
    for (const stream of streamOptions) {
      const option = document.createElement("option");
      option.value = stream;
      option.textContent = stream;
      this.mappingStream.append(option);
    }
  }

  populateFeatures(stream) {
    this.mappingFeature.innerHTML = "";
    for (const featureId of this.getFeaturesForStream(stream)) {
      const option = document.createElement("option");
      option.value = featureId;
      option.textContent = featureId;
      this.mappingFeature.append(option);
    }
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

    const editorLocked = mode === "editor";
    this.toggleMappings.disabled = editorLocked;
    this.togglePhysics.disabled = editorLocked;
    this.toggleGravity.disabled = editorLocked || !settings.physicsEnabled;
  }

  setSelectedPart(part) {
    if (!part) {
      this.selectedMeta.textContent = "None selected";
      this.partName.value = "";
      return;
    }
    this.selectedMeta.textContent = `${part.id} (${part.shape.type})`;
    this.partName.value = part.name;
    this.partFill.value = normalizeColor(part.visual.fill);
  }

  setStatus(text) {
    this.statusText.textContent = text;
  }

  setPartOptions(parts, selectedPartId) {
    const existing = this.mappingTargetPart.value;
    this.mappingTargetPart.innerHTML = "";
    for (const part of parts) {
      const option = document.createElement("option");
      option.value = part.id;
      option.textContent = `${part.name} (${part.id})`;
      this.mappingTargetPart.append(option);
    }

    const nextValue = selectedPartId ?? existing;
    if (nextValue && parts.some((part) => part.id === nextValue)) {
      this.mappingTargetPart.value = nextValue;
    }
  }

  setMappings(mappings) {
    this.mappingList.innerHTML = "";
    for (const mapping of mappings) {
      const item = document.createElement("li");
      item.textContent = `${mapping.source.featureIds.join(", ")} -> ${mapping.target.id}.${mapping.target.prop} (${mapping.operator.kind})`;
      this.mappingList.append(item);
    }
  }

  focusPartName() {
    this.partName.focus();
    this.partName.select();
  }

  readMappingForm() {
    return {
      flow: this.mappingFlow.value,
      stream: this.mappingStream.value,
      featureId: this.mappingFeature.value,
      operator: this.mappingOperator.value,
      targetPartId: this.mappingTargetPart.value,
      targetProp: this.mappingTargetProp.value,
    };
  }
}

function normalizeColor(color) {
  if (typeof color !== "string") return "#f6d08a";
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return "#f6d08a";
}
