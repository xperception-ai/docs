document.documentElement.dataset.xpDocs = "true";

(() => {
  const TOOL_SELECTOR = "[data-xp-calibration-tool]";
  let dependencyPromise = null;

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "true") {
          resolve();
          return;
        }
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = false;
      script.addEventListener("load", () => {
        script.dataset.loaded = "true";
        resolve();
      }, { once: true });
      script.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
      document.head.appendChild(script);
    });
  }

  function ensureThreeDependencies(root) {
    if (window.THREE && window.THREE.OrbitControls) {
      return Promise.resolve();
    }

    if (dependencyPromise) {
      return dependencyPromise;
    }

    const threeSrc = root.dataset.threeSrc;
    const orbitControlsSrc = root.dataset.orbitControlsSrc;

    dependencyPromise = loadScriptOnce(threeSrc)
      .then(() => loadScriptOnce(orbitControlsSrc))
      .catch((error) => {
        dependencyPromise = null;
        throw error;
      });

    return dependencyPromise;
  }

  function setStatus(root, message, state = "info") {
    const status = root.querySelector("[data-calibration-status]");
    if (!status) return;
    status.hidden = !message;
    status.textContent = message || "";
    status.dataset.state = state;
  }

  function bootCalibrationTool(root) {
    if (root.dataset.initialized === "true") {
      return;
    }

    const THREE = window.THREE;
    if (!THREE || !THREE.OrbitControls) {
      setStatus(root, "3D viewer dependencies are missing.", "error");
      return;
    }

    const container = root.querySelector("[data-threejs-container]");
    const downloadButton = root.querySelector("[data-calibration-download]");
    const output = root.querySelector("#outputPoses");
    const eulerSettings = root.querySelector("#eulerSettings");
    if (!container || !downloadButton || !output || !eulerSettings) {
      setStatus(root, "Calibration tool markup is incomplete.", "error");
      return;
    }

    root.dataset.initialized = "true";
    setStatus(root, "");

    const state = {
      activeVisuals: [],
      generatedPoses: null,
      resizeObserver: null,
      animationFrame: null,
    };

    const _add = (a, b) => a.map((v, i) => v + b[i]);
    const _sub = (a, b) => a.map((v, i) => v - b[i]);
    const _scale = (a, s) => a.map((v) => v * s);
    const _dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
    const _cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const _norm = (a) => Math.sqrt(_dot(a, a));
    const _lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

    class Pose {
      constructor(translation, rotationVector) {
        this.translation = translation;
        this.rotationVector = rotationVector;
      }
    }

    class WorkspacePyramid {
      constructor(apex, baseCornerA, baseCornerB, baseCenterLow) {
        this.apex = apex;
        this.baseCornerA = baseCornerA;
        this.baseCornerB = baseCornerB;
        this.baseCenterLow = baseCenterLow;
      }

      static fromTaughtMarkers(topAxisQuarter, sideEdgeMidA, sideEdgeMidB, baseCenter) {
        const apexTranslation = [0, 1, 2].map((i) => ((4.0 * topAxisQuarter.translation[i]) - baseCenter.translation[i]) / 3.0);
        const apex = new Pose(apexTranslation, [...topAxisQuarter.rotationVector]);
        const baseCornerA = new Pose([0, 1, 2].map((i) => (2.0 * sideEdgeMidA.translation[i]) - apex.translation[i]), [...sideEdgeMidA.rotationVector]);
        const baseCornerB = new Pose([0, 1, 2].map((i) => (2.0 * sideEdgeMidB.translation[i]) - apex.translation[i]), [...sideEdgeMidB.rotationVector]);
        return new WorkspacePyramid(apex, baseCornerA, baseCornerB, new Pose([...baseCenter.translation], [...baseCenter.rotationVector]));
      }

      baseSquareVertices() {
        const center = this.baseCenterLow.translation;
        const axis = _sub(center, this.apex.translation);
        const axisLength = _norm(axis);
        if (axisLength <= 1e-9) {
          return [this.baseCornerA.translation, this.baseCornerB.translation, this.baseCornerB.translation, this.baseCornerA.translation];
        }

        const axisDir = axis.map((v) => v / axisLength);
        let u = _sub(this.baseCornerA.translation, center);
        u = _sub(u, _scale(axisDir, _dot(u, axisDir)));

        if (_norm(u) <= 1e-9) {
          let vB = _sub(this.baseCornerB.translation, center);
          u = _sub(vB, _scale(axisDir, _dot(vB, axisDir)));
        }

        if (_norm(u) <= 1e-9) {
          return [this.baseCornerA.translation, this.baseCornerB.translation, this.baseCornerB.translation, this.baseCornerA.translation];
        }

        let v = _cross(axisDir, u);
        v = _scale(v, _norm(u) / _norm(v));

        return [
          _add(center, u),
          _add(center, v),
          _sub(center, u),
          _sub(center, v),
        ];
      }
    }

    class CalibrationSampler {
      constructor(workspace, orientation, seed = 7, wrist3RotationRangeRad = 0.5, tiltRangeRad = 0.2, minHeightRatio = 0.1) {
        this.workspace = workspace;
        this.orientation = orientation;
        this.seed = seed;
        this.wrist3RotationRangeRad = wrist3RotationRangeRad;
        this.tiltRangeRad = tiltRangeRad;
        this.minHeightRatio = minHeightRatio;
      }

      sample(count) {
        const rng = createSeededRNG(this.seed);
        const poses = [];
        const baseVertices = this.workspace.baseSquareVertices();
        const randomUniform = (min, max) => min + rng() * (max - min);
        const axisVec = _sub(this.workspace.baseCenterLow.translation, this.workspace.apex.translation);
        const axisLen = _norm(axisVec);
        const axisDir = axisLen > 1e-9 ? _scale(axisVec, 1 / axisLen) : [0, 0, 1];
        const taqHeightRatio = 0.25;

        for (let i = 0; i < count; i += 1) {
          let h;
          let basePoint;
          let xyz;
          let axisHeightRatio;
          let attempts = 0;

          do {
            h = sampleVolumeHeightRatio(rng, this.minHeightRatio);
            basePoint = sampleSquarePoint(baseVertices, rng);
            xyz = _lerp(this.workspace.apex.translation, basePoint, h);
            const toPoint = _sub(xyz, this.workspace.apex.translation);
            axisHeightRatio = _dot(toPoint, axisDir) / axisLen;
            attempts += 1;
          } while (axisHeightRatio < taqHeightRatio && attempts < 50);

          const wristRotation = randomUniform(-this.wrist3RotationRangeRad, this.wrist3RotationRangeRad);
          const tiltX = randomUniform(-this.tiltRangeRad, this.tiltRangeRad);
          const tiltY = randomUniform(-this.tiltRangeRad, this.tiltRangeRad);
          const newRotation = rotateAroundToolXYZ(this.orientation, tiltX, tiltY, wristRotation);
          poses.push(new Pose(xyz, newRotation));
        }

        return poses;
      }
    }

    function rv2quat(rv) {
      const angle = _norm(rv);
      const q = new THREE.Quaternion();
      if (angle > 1e-9) {
        const axis = new THREE.Vector3(rv[0] / angle, rv[1] / angle, rv[2] / angle);
        q.setFromAxisAngle(axis, angle);
      } else {
        q.set(0, 0, 0, 1);
      }
      return q;
    }

    function quat2euler(q, order, useDegrees) {
      const euler = new THREE.Euler().setFromQuaternion(q, order);
      const factor = useDegrees ? (180 / Math.PI) : 1;
      return [euler.x * factor, euler.y * factor, euler.z * factor];
    }

    function createSeededRNG(seed) {
      return function seededRandom() {
        let t = seed += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function sampleVolumeHeightRatio(rng, minHeightRatio) {
      return minHeightRatio + (1 - minHeightRatio) * Math.cbrt(rng());
    }

    function sampleSquarePoint(vertices, rng) {
      const top = _lerp(vertices[0], vertices[1], rng());
      const bottom = _lerp(vertices[3], vertices[2], rng());
      return _lerp(top, bottom, rng());
    }

    function rotateAroundToolXYZ(baseRotation, tiltX, tiltY, wristRotation) {
      return [baseRotation[0] + tiltX, baseRotation[1] + tiltY, baseRotation[2] + wristRotation];
    }

    THREE.Object3D.DefaultUp.set(0, 0, 1);

    let scene;
    let camera;
    let renderer;
    let controls;

    try {
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0xf0f0f0);

      camera = new THREE.PerspectiveCamera(45, 1, 0.01, 10);
      camera.position.set(1.5, 1.5, 1.0);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      container.appendChild(renderer.domElement);

      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 0, 0);
      controls.update();

      const grid = new THREE.GridHelper(2, 20);
      grid.rotation.x = Math.PI / 2;
      scene.add(grid);
      scene.add(new THREE.AxesHelper(0.3));
    } catch (error) {
      console.error("Failed to initialize 3D viewer:", error);
      setStatus(root, "3D viewer initialization failed in this browser.", "error");
      return;
    }

    function resizeRenderer() {
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    }

    function animate() {
      state.animationFrame = window.requestAnimationFrame(animate);
      renderer.render(scene, camera);
    }

    function createMarkerSphere(pose, colorHex, size = 0.03) {
      const geom = new THREE.SphereGeometry(size, 16, 16);
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const sphere = new THREE.Mesh(geom, mat);
      sphere.position.set(...pose.translation);
      return sphere;
    }

    function updateThreeJS(workspace, poses, inputMarkers) {
      state.activeVisuals.forEach((visual) => scene.remove(visual));
      state.activeVisuals = [];

      const markerMeshes = [
        createMarkerSphere(inputMarkers.taq, 0xffa500),
        createMarkerSphere(inputMarkers.sea, 0x008000),
        createMarkerSphere(inputMarkers.seb, 0x006400),
        createMarkerSphere(inputMarkers.bc, 0x800080),
      ];
      markerMeshes.forEach((mesh) => {
        scene.add(mesh);
        state.activeVisuals.push(mesh);
      });

      const apex = new THREE.Vector3(...workspace.apex.translation);
      const baseVerts = workspace.baseSquareVertices().map((vertex) => new THREE.Vector3(...vertex));
      const pyramidMaterial = new THREE.LineBasicMaterial({ color: 0x0000ff, opacity: 0.3, transparent: true });

      baseVerts.forEach((vertex) => {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([apex, vertex]), pyramidMaterial);
        scene.add(line);
        state.activeVisuals.push(line);
      });

      const baseLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([...baseVerts, baseVerts[0]]), pyramidMaterial);
      scene.add(baseLine);
      state.activeVisuals.push(baseLine);

      const pointMaterial = new THREE.PointsMaterial({ color: 0xff0000, size: 0.02 });
      poses.forEach((pose) => {
        const position = new THREE.Vector3(...pose.translation);
        const point = new THREE.Points(new THREE.BufferGeometry().setFromPoints([position]), pointMaterial);
        scene.add(point);
        state.activeVisuals.push(point);

        const q = rv2quat(pose.rotationVector);
        const axisHelper = new THREE.AxesHelper(0.08);
        axisHelper.position.copy(position);
        axisHelper.quaternion.copy(q);
        scene.add(axisHelper);
        state.activeVisuals.push(axisHelper);
      });
    }

    function getFieldValue(id) {
      return root.querySelector(`#${id}`);
    }

    function getPoseFromDOM(prefix) {
      return new Pose(
        [
          parseFloat(getFieldValue(`${prefix}_x`).value),
          parseFloat(getFieldValue(`${prefix}_y`).value),
          parseFloat(getFieldValue(`${prefix}_z`).value),
        ],
        [0, 3.14, 0],
      );
    }

    function getFormattedOrientation(pose) {
      const orientationType = getFieldValue("orientFormat").value;
      const q = rv2quat(pose.rotationVector);

      if (orientationType === "quaternion") {
        return [q.x, q.y, q.z, q.w];
      }

      if (orientationType === "euler") {
        const order = getFieldValue("eulerOrder").value;
        const useDegrees = getFieldValue("eulerUnit").value === "degrees";
        return quat2euler(q, order, useDegrees);
      }

      return pose.rotationVector;
    }

    function updateOutputPreview() {
      if (!state.generatedPoses) {
        return;
      }

      const format = getFieldValue("exportFormat").value;
      const orientType = getFieldValue("orientFormat").value;

      let orientKeys = ["Rx", "Ry", "Rz"];
      if (orientType === "quaternion") orientKeys = ["Qx", "Qy", "Qz", "Qw"];
      else if (orientType === "euler") orientKeys = ["Ex", "Ey", "Ez"];

      if (format === "json") {
        const outArr = state.generatedPoses.map((pose) => {
          const orientArray = getFormattedOrientation(pose);
          const orientObject = {};
          orientKeys.forEach((key, index) => {
            orientObject[key] = orientArray[index];
          });
          return { translation: pose.translation, orientation: orientObject };
        });
        output.value = JSON.stringify(outArr, null, 2);
        return;
      }

      if (format === "csv") {
        let csv = `X,Y,Z,${orientKeys.join(",")}\n`;
        state.generatedPoses.forEach((pose) => {
          const orientArray = getFormattedOrientation(pose);
          csv += [...pose.translation, ...orientArray].map((value) => value.toFixed(6)).join(",") + "\n";
        });
        output.value = csv;
        return;
      }

      if (format === "urscript") {
        let urscript = "def get_calibration_poses():\n  return [\n";
        state.generatedPoses.forEach((pose, index) => {
          const orientArray = getFormattedOrientation(pose);
          const numbers = [...pose.translation, ...orientArray].map((value) => value.toFixed(5)).join(", ");
          urscript += `    p[${numbers}]${index < state.generatedPoses.length - 1 ? "," : ""}\n`;
        });
        urscript += "  ]\nend";
        output.value = urscript;
        return;
      }

      let yaml = "calibration_poses:\n";
      state.generatedPoses.forEach((pose) => {
        const orientArray = getFormattedOrientation(pose);
        yaml += `  - position: [${pose.translation.map((value) => value.toFixed(5)).join(", ")}]\n`;
        yaml += `    orientation: [${orientArray.map((value) => value.toFixed(5)).join(", ")}]\n`;
      });
      output.value = yaml;
    }

    function toggleEulerSettings() {
      const orientFormat = getFieldValue("orientFormat").value;
      eulerSettings.hidden = orientFormat !== "euler";
      updateOutputPreview();
    }

    function generatePoses() {
      try {
        const markers = {
          taq: getPoseFromDOM("taq"),
          sea: getPoseFromDOM("sea"),
          seb: getPoseFromDOM("seb"),
          bc: getPoseFromDOM("bc"),
        };

        const count = parseInt(getFieldValue("sampleCount").value, 10);
        const seed = parseInt(getFieldValue("seed").value, 10);
        const workspace = WorkspacePyramid.fromTaughtMarkers(markers.taq, markers.sea, markers.seb, markers.bc);
        const sampler = new CalibrationSampler(workspace, workspace.apex.rotationVector, seed);

        state.generatedPoses = sampler.sample(count);
        updateThreeJS(workspace, state.generatedPoses, markers);
        updateOutputPreview();
      } catch (error) {
        console.error("Error generating poses:", error);
        setStatus(root, "Failed to generate poses. Check the marker values and try again.", "error");
      }
    }

    function exportFile() {
      if (!state.generatedPoses) {
        return;
      }

      const format = getFieldValue("exportFormat").value;
      const content = output.value;
      let mime = "text/plain";
      let ext = "txt";

      if (format === "json") {
        mime = "application/json";
        ext = "json";
      } else if (format === "csv") {
        mime = "text/csv";
        ext = "csv";
      } else if (format === "urscript") {
        ext = "script";
      } else if (format === "yaml") {
        mime = "text/yaml";
        ext = "yaml";
      }

      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `calibration_poses.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    const inputs = root.querySelectorAll("input, select");
    inputs.forEach((input) => {
      input.addEventListener("input", generatePoses);
      input.addEventListener("change", generatePoses);
    });

    getFieldValue("orientFormat").addEventListener("change", toggleEulerSettings);
    getFieldValue("eulerOrder").addEventListener("change", updateOutputPreview);
    getFieldValue("eulerUnit").addEventListener("change", updateOutputPreview);
    getFieldValue("exportFormat").addEventListener("change", updateOutputPreview);
    downloadButton.addEventListener("click", exportFile);

    resizeRenderer();
    animate();

    if (window.ResizeObserver) {
      state.resizeObserver = new ResizeObserver(() => resizeRenderer());
      state.resizeObserver.observe(container);
    } else {
      window.addEventListener("resize", resizeRenderer);
    }

    toggleEulerSettings();
    generatePoses();
    root._xpCalibrationCleanup = () => {
      if (state.resizeObserver) {
        state.resizeObserver.disconnect();
      } else {
        window.removeEventListener("resize", resizeRenderer);
      }
      if (state.animationFrame) {
        window.cancelAnimationFrame(state.animationFrame);
      }
      renderer.dispose();
      controls.dispose();
    };
  }

  function cleanupCalibrationTools() {
    document.querySelectorAll(TOOL_SELECTOR).forEach((root) => {
      if (typeof root._xpCalibrationCleanup === "function") {
        root._xpCalibrationCleanup();
        delete root._xpCalibrationCleanup;
        delete root.dataset.initialized;
      }
    });
  }

  function initializeCalibrationTools() {
    const tools = document.querySelectorAll(TOOL_SELECTOR);
    if (!tools.length) {
      return;
    }

    tools.forEach((root) => {
      setStatus(root, "Loading 3D dependencies...");
      ensureThreeDependencies(root)
        .then(() => bootCalibrationTool(root))
        .catch((error) => {
          console.error(error);
          setStatus(root, "Unable to load 3D dependencies for the calibration tool.", "error");
        });
    });
  }

  const onPageChange = () => {
    cleanupCalibrationTools();
    initializeCalibrationTools();
  };

  if (typeof document$ !== "undefined" && document$.subscribe) {
    document$.subscribe(onPageChange);
  } else {
    document.addEventListener("DOMContentLoaded", onPageChange, { once: true });
  }
})();
