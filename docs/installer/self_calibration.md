# Self Calibration

Self-calibration is the procedure used to estimate the transform between the robot frame and the camera connected to the xPerception system.
This calibration should be performed with a ChArUco board or a checkerboard sized for the target workcell.
Operationally, calibration is a dedicated mode of the same `TCP` connection described in [Robot setup](robot_setup.md): once the robot sends `calibrate`, the handler stops serving `next` results and starts accepting calibration samples.

This page focuses on the robot-side workflow:

- how to enter calibration mode
- which pose payloads can be sent
- how to stop calibration cleanly
- how to prepare a stable set of robot poses before collecting samples

## What The Robot Program Must Guarantee

For calibration to be usable, the robot-side program must guarantee all of the following:

- every reported pose is expressed in a single, consistent robot reference frame
- the same tool definition is used for every sample in the same calibration run
- the robot is stationary when each sample is sent
- the robot waits for the xPerception acknowledgement before sending the next sample

If any of these conditions changes during the sequence, discard the run and restart calibration.

## When To Run It

Run self-calibration whenever one of the following conditions applies:

- the camera or sensing head has been moved
- the robot base, tool, or fixture reference has changed
- the workcell was mechanically reworked
- pick poses are consistently offset even though detections are stable

As a practical rule, calibration should be repeated after any intervention that can alter the relative pose between the robot and the perception system.
In many cases, the calibration process can be executed autonomously by the robot itself and triggered at regular intervals or whenever the robotic cell is idle.

## Minimal Calibration Control Flow

The following exchange shows the expected control flow of the calibration, independent of the robot programming language:

1. Robot connects to the xPerception TCP handler (if not already connected).
2. Robot sends `calibrate`.
3. xPerception acknowledges with `ok` or `{"status":"ok"}`.
4. Robot moves to pose 1 and sends pose sample 1.
5. Robot moves to pose 2 and sends pose sample 2.
6. Repeat until the full calibration set has been acquired.
7. Robot sends `stop` or `{"status":"stop"}`.
8. xPerception finalizes the procedure and may return the computed calibration output.

## Planning The Calibration Poses

To make pose preparation easier, we provide a small tool that takes four markers approximating the workspace envelope, generates a reproducible set of calibration waypoints from a random seed, and previews the sampled points in 3D. The generated poses can be exported in a variety of formats.

The helper is meant to prepare a set of candidate waypoints for the robot program to execute.

### Pose Generator

<div
  class="xp-calibration-tool"
  data-xp-calibration-tool
  data-three-src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"
  data-orbit-controls-src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"
>
  <div class="xp-calibration-tool__shell">
    <div class="xp-calibration-tool__header">
      <div>
        <p class="xp-calibration-tool__eyebrow">Interactive Helper</p>
        <h3 class="xp-calibration-tool__title">Robot Workspace Calibration Sampler</h3>
      </div>
      <p class="xp-calibration-tool__summary">
        Teach four workspace markers, generate a reproducible pose set, preview it in 3D, and export it in the format expected by the robot-side workflow.
      </p>
    </div>

    <div class="xp-calibration-tool__status" data-calibration-status>
      Loading 3D dependencies...
    </div>

    <div class="xp-calibration-tool__stack">
      <section class="xp-calibration-tool__section">
        <div class="xp-calibration-tool__section-header">
          <h4>1. Input Taught Markers</h4>
          <p class="xp-calibration-tool__section-copy">Teach the four reference points that define the approximate workspace envelope.</p>
        </div>
        <div class="xp-calibration-tool__markers-grid">
          <div class="xp-calibration-tool__marker-panel">
            <div class="xp-calibration-tool__marker-title">Top Axis Quarter <span class="xp-calibration-tool__dot" style="background: orange;"></span></div>
            <div class="xp-calibration-tool__marker-desc">Represents a point approximately 1/4 down the central vertical axis from the top. Used to establish the height and apex orientation.</div>
            <div class="xp-calibration-tool__xyz-grid">
              <div><label>X</label><input type="number" id="taq_x" value="0.5" step="0.01"></div>
              <div><label>Y</label><input type="number" id="taq_y" value="0.0" step="0.01"></div>
              <div><label>Z</label><input type="number" id="taq_z" value="0.6" step="0.01"></div>
            </div>
          </div>

          <div class="xp-calibration-tool__marker-panel">
            <div class="xp-calibration-tool__marker-title">Side Edge Mid A <span class="xp-calibration-tool__dot" style="background: green;"></span></div>
            <div class="xp-calibration-tool__marker-desc">Midpoint of the first side edge. Helps determine the spread and rotation of the workspace base.</div>
            <div class="xp-calibration-tool__xyz-grid">
              <div><label>X</label><input type="number" id="sea_x" value="0.6" step="0.01"></div>
              <div><label>Y</label><input type="number" id="sea_y" value="-0.1" step="0.01"></div>
              <div><label>Z</label><input type="number" id="sea_z" value="0.35" step="0.01"></div>
            </div>
          </div>

          <div class="xp-calibration-tool__marker-panel">
            <div class="xp-calibration-tool__marker-title">Side Edge Mid B <span class="xp-calibration-tool__dot" style="background: darkgreen;"></span></div>
            <div class="xp-calibration-tool__marker-desc">Midpoint of the adjacent side edge. Together with A, defines the rectangular base.</div>
            <div class="xp-calibration-tool__xyz-grid">
              <div><label>X</label><input type="number" id="seb_x" value="0.4" step="0.01"></div>
              <div><label>Y</label><input type="number" id="seb_y" value="0.1" step="0.01"></div>
              <div><label>Z</label><input type="number" id="seb_z" value="0.35" step="0.01"></div>
            </div>
          </div>

          <div class="xp-calibration-tool__marker-panel">
            <div class="xp-calibration-tool__marker-title">Base Center <span class="xp-calibration-tool__dot" style="background: purple;"></span></div>
            <div class="xp-calibration-tool__marker-desc">The absolute center point of the workspace base floor.</div>
            <div class="xp-calibration-tool__xyz-grid">
              <div><label>X</label><input type="number" id="bc_x" value="0.5" step="0.01"></div>
              <div><label>Y</label><input type="number" id="bc_y" value="0.0" step="0.01"></div>
              <div><label>Z</label><input type="number" id="bc_z" value="0.0" step="0.01"></div>
            </div>
          </div>
        </div>
      </section>

      <section class="xp-calibration-tool__section">
        <div class="xp-calibration-tool__section-header">
          <h4>2. Sampler Config</h4>
          <p class="xp-calibration-tool__section-copy">Choose how many poses to generate and which deterministic seed should reproduce the same sequence.</p>
        </div>
        <div class="xp-calibration-tool__config-row">
          <div>
            <label>Sample Count</label>
            <input type="number" id="sampleCount" value="35">
          </div>
          <div>
            <label>Random Seed</label>
            <input type="number" id="seed" value="7">
          </div>
        </div>
      </section>

      <section class="xp-calibration-tool__section">
        <div class="xp-calibration-tool__section-header">
          <h4>3. 3D Workspace Visualization</h4>
          <p class="xp-calibration-tool__section-copy">Preview the generated pose cloud and confirm that the sampled volume matches the intended workspace.</p>
        </div>
        <div class="xp-calibration-tool__viewport" data-threejs-container></div>

        <div class="xp-calibration-tool__legend">
          <strong>Visualization Legend:</strong>
          <div class="xp-calibration-tool__legend-row">
            <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: blue; border-radius: 0;"></span> Workspace Limits</span>
            <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: red;"></span> Generated Pose</span>
            <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__axes-label">RGB</span> Tool Axes</span>
          </div>
          <div class="xp-calibration-tool__legend-divider">
            <strong>Taught Markers:</strong>
            <div class="xp-calibration-tool__legend-row">
              <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: orange;"></span> Top Axis</span>
              <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: green;"></span> Side Mid A</span>
              <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: darkgreen;"></span> Side Mid B</span>
              <span class="xp-calibration-tool__legend-item"><span class="xp-calibration-tool__dot" style="background: purple;"></span> Base Center</span>
            </div>
          </div>
        </div>
      </section>

      <section class="xp-calibration-tool__section">
        <div class="xp-calibration-tool__section-header">
          <h4>4. Export Configuration</h4>
          <p class="xp-calibration-tool__section-copy">Choose the target orientation encoding, inspect the generated payload, and download it as a file.</p>
        </div>
        <div class="xp-calibration-tool__config-row">
          <div>
            <label>Output File Format</label>
            <select id="exportFormat">
              <option value="json">JSON (Raw Objects)</option>
              <option value="csv">CSV (Table)</option>
              <option value="urscript">Universal Robots (URScript)</option>
              <option value="yaml">YAML (ROS Config)</option>
            </select>
          </div>
          <div>
            <label>Orientation Format</label>
            <select id="orientFormat">
              <option value="rotvec">Rotation Vector (Rx, Ry, Rz)</option>
              <option value="euler">Euler Angles</option>
              <option value="quaternion">Quaternion (X, Y, Z, W)</option>
            </select>
          </div>
        </div>

        <div class="xp-calibration-tool__config-row xp-calibration-tool__euler-settings" id="eulerSettings" hidden>
          <div>
            <label>Euler Order</label>
            <select id="eulerOrder">
              <option value="XYZ">XYZ</option>
              <option value="XZY">XZY</option>
              <option value="YXZ">YXZ</option>
              <option value="YZX">YZX</option>
              <option value="ZXY">ZXY</option>
              <option value="ZYX">ZYX (Yaw-Pitch-Roll)</option>
            </select>
          </div>
          <div>
            <label>Angle Unit</label>
            <select id="eulerUnit">
              <option value="radians">Radians</option>
              <option value="degrees">Degrees</option>
            </select>
          </div>
        </div>

        <button type="button" class="xp-calibration-tool__download" data-calibration-download>Download Configuration File</button>
        <textarea id="outputPoses" readonly placeholder="Generated poses will appear here..." class="xp-calibration-tool__output"></textarea>
      </section>
    </div>
  </div>
</div>

## How To Use The Pose Generator

The helper page is not part of the wire protocol. It is an operator tool to define a reasonable sampling trajectory before implementing the robot program.

### 1. Teach the four reference markers

The page expects these four points:

- `Top Axis Quarter`: a point roughly one quarter of the way down from the top of the workspace axis
- `Side Edge Mid A`: midpoint of one lateral edge
- `Side Edge Mid B`: midpoint of the adjacent lateral edge
- `Base Center`: center of the workspace floor or lower working plane

Together, these markers describe a coarse workspace pyramid from which calibration points are sampled.

### 2. Choose sample density

Two controls determine reproducibility:

- `Sample Count`: how many candidate poses are generated
- `Random Seed`: the deterministic seed used by the sampler

Keeping the same seed allows you to regenerate the same set after refining marker positions or output format.

### 3. Export and adapt for the robot program

The generated file is a planning aid, not the final runtime protocol message. Before using the poses in a robot program, confirm:

- the pose order matches the execution order you want on the robot
- the orientation representation matches what the robot controller expects
- the coordinate frame used by the exported poses is the same frame you will report back during calibration

## Complete Calibration Lifecycle

The calibration exchange uses the same socket and line-delimited contract as the runtime interface:

- messages sent by the robot end with `\n`
- replies from xPerception also end with `\n`
- once calibration starts, the robot should send samples instead of `next`

### 1. Enter calibration mode

Send the calibration command on the existing TCP connection:

<div class="socket-message socket-message--send">
  <div class="socket-message__title">Robot &gt; xPerception</div>
  <pre><code>calibrate\n</code></pre>
</div>

The acknowledgement depends on the selected handler.

=== "Text Mode"

    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception &gt; Robot</div>
      <pre><code>ok\n</code></pre>
    </div>

=== "JSON Mode"

    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception &gt; Robot</div>
      <pre><code>{"status":"ok"}\n</code></pre>
    </div>

After this point, the handler expects calibration samples.

### 2. Stream calibration samples

Each sample represents the current robot tool pose at a calibration waypoint. The exact numeric format depends on the pose convention used by the robot or controller being interfaced.

The currently accepted payload families are:

- position only: `x,y,z`

Or, depending on the target robot/controller convention:

- position plus Euler angles: `x,y,z,rx,ry,rz`
- position plus quaternion: `x,y,z,qx,qy,qz,qw`
- homogeneous transform matrix: 16 numeric values flattened row by row

!!! warning
    The robot should move to a pose, wait until motion is fully settled, and only then send the corresponding sample. Sending poses while the robot is still moving usually lowers calibration quality. Additionally, wait for the robot response before proceeding with the next sample.

!!! note
    This page describes the transport contract only. The numeric unit system and the exact pose convention chosen for the robot/controller interface must remain consistent across all samples in the same run.

Below you can find the message format to send for each modality:

=== "Text Mode"

    For line-oriented text mode, the payload is sent as one line per sample.

    Position only:

    <div class="socket-message socket-message--send">
        <div class="socket-message__title">Robot &gt; xPerception</div>
        <pre><code>0.412,0.038,0.521\n</code></pre>
    </div>

    Position plus Euler angles:

    <div class="socket-message socket-message--send">
        <div class="socket-message__title">Robot &gt; xPerception</div>
        <pre><code>0.412,0.038,0.521,3.1416,0.0000,0.0000\n</code></pre>
    </div>

    Position plus quaternion:

    <div class="socket-message socket-message--send">
        <div class="socket-message__title">Robot &gt; xPerception</div>
        <pre><code>0.412,0.038,0.521,0.0000,0.0000,0.0000,1.0000\n</code></pre>
    </div>

    If the robot/controller interface uses a rotation matrix convention, send a homogeneous transform matrix flattened row by row:
    <div class="socket-message socket-message--send">
        <div class="socket-message__title">Robot &gt; xPerception</div>
        <pre><code>1.0,0.0,0.0,0.4,0.0,0.5,-0.5,0.1,0.0,0.5,0.5,0.2,0.0,0.0,0.0,1.0\n</code></pre>
    </div>

    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception &gt; Robot</div>
      <pre><code>ok\n</code></pre>
    </div>

=== "JSON Mode"

    In JSON mode, one JSON object is sent on each line. A structured payload such as the following is accepted:

    <div class="socket-message socket-message--send">
        <div class="socket-message__title">Robot &gt; xPerception</div>
        <pre><code>{"status":"continue","tool_position":[0.1,0.2,0.3],"tool_rotation":[0.0,0.0,0.0,1.0]}\n</code></pre>
    </div>

    This format is convenient when the robot-side software already manipulates structured pose objects and can serialize them directly.

    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception &gt; Robot</div>
      <pre><code>{"status":"ok"}\n</code></pre>
    </div>

### 3. Stop calibration

When enough samples have been collected, send the stop command that matches the selected mode.

=== "Text Mode"

    <div class="socket-message socket-message--send">
      <div class="socket-message__title">Robot &gt; xPerception</div>
      <pre><code>stop\n</code></pre>
    </div>

=== "JSON Mode"

    <div class="socket-message socket-message--send">
      <div class="socket-message__title">Robot &gt; xPerception</div>
      <pre><code>{"status":"stop"}\n</code></pre>
    </div>

When calibration terminates, the TCP finalizes the run. Depending on the installed backend and output settings, it will return the computed `calibration_matrix` result, that can be used from the robot if necessary. Consider that the actions are already send in the robot reference system obtained through the computed calibration matrix.

## Recommended Robot-Side Procedure

The protocol is intentionally simple, but the quality of the result depends heavily on the pose set and on execution discipline. A practical workflow is:

1. Enter calibration mode with `calibrate`
2. Move the robot through a distributed set of calibration poses that cover the useful camera volume
3. At each waypoint, wait for the robot to settle and send the measured tool pose
4. After the full set has been collected, send `stop`
5. The last calibration matrix is then used during normal operations to directly output actions in the robot-reference system

Good pose sets usually have these properties:

- they cover different heights, not only one horizontal plane
- they span the usable area laterally, not only the center
- they include mild orientation changes rather than one repeated wrist orientation
- they avoid singularities, joint limits, and poses close to collisions
