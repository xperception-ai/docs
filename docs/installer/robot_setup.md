# Robot Setup

xPerception currently supports robot integration over `TCP`, with two output modalities:

- `tcp-text`: line-based plain text messages
- `tcp-json`: line-based JSON messages

You choose the preferred modality during installation. In the current implementation, the selected output handler fixes the protocol for that deployment, so switching between text and JSON means deploying the corresponding handler rather than negotiating a new mode on the same socket.

If your robot or controller requires a different communication style, additional modalities can be added by [contacting us](mailto:info@xperception.ai).

## Read This Before You Start

To implement the robot-side client, the integrator must know:

- the xPerception host IP address or DNS name
- the TCP port to connect to, `7777` by default
- whether the deployment uses `tcp-text` or `tcp-json`
- which pose representation must be used for the target robot or controller during calibration

If any of these items is still undecided, stop the robot-side implementation until the deployment contract is fixed. The examples on this page assume those choices are already known.

## Connection Model

The robot side should act as the `TCP client` and connect to the xPerception output handler, which acts as the `TCP server`. By default, the server listens on port `7777`.

The socket contract is line-delimited:

- Commands sent by the robot must end with `\n`
- Responses from xPerception also end with `\n`
- In text mode, the handler returns one or more plain-text lines
- In JSON mode, the handler returns one JSON object per line for result payloads

!!! note
    The transport content is the same for both handlers. The only difference is the payload format.

## Choosing The Protocol

| Mode       | Best when                                      | Response style       |
| ---------- | ---------------------------------------------- | -------------------- |
| `tcp-text` | The robot side prefers simple string parsing   | CSV-like lines.      |
| `tcp-json` | The robot side already uses structured parsing | JSON object per line |

Operationally, both handlers are triggered through the same commands:

- `status`
- `next`
- `calibrate`

The commands are sent as plain text in both `tcp-text` and `tcp-json` modes. Details about the `calibrate` command are available in the [self-calibration section](self_calibration.md).

!!! note
    `tcp-json` changes the format of result payloads, not the command words. The robot still sends plain-text commands such as `status\n`, `next\n`, and `calibrate\n`.

## Pose Convention

The pose convention is not meant to be an abstract installation choice. It must be selected to match the robot or controller that exchanges data with xPerception.

Use the same convention on both sides of the interface:

- if the robot controller exposes Cartesian targets as position plus Euler angles, use `x,y,z,rx,ry,rz`, be aware that order matter
- if the robot-side software uses quaternions, use `x,y,z,qx,qy,qz,qw`
- if the robot/controller integration is based on homogeneous transforms, use the 4x4 matrix flattened row by row

The important rule is consistency: the same robot-side convention used to send calibration poses should also be the convention expected by that robot integration when interpreting pose outputs.

## Communication Lifecycle

### 1. Open the socket

Connect from the robot side to:

```text
connect <xPerception-host-ip>:7777
```

!!! warning
    Make sure the robot controller, gateway PC, or industrial IPC can reach the xPerception host on `TCP 7777`.

### 2. Optionally check readiness

<div class="socket-message socket-message--send">
  <div class="socket-message__title">Robot > xPerception</div>
  <pre><code>status\n</code></pre>
</div>

In both `tcp-json` and `tcp-text` modes:
<div class="socket-message socket-message--receive">
  <div class="socket-message__title">xPerception > Robot</div>
  <pre><code>ready\n</code></pre>
</div>

During calibration, it returns:
<div class="socket-message socket-message--receive">
  <div class="socket-message__title">xPerception > Robot</div>
  <pre><code>calibrating\n</code></pre>
</div>

Use `status` when the robot program needs to distinguish normal production from calibration mode before issuing `next`.


### 3. Request the next detection result

<div class="socket-message socket-message--send">
  <div class="socket-message__title">Robot > xPerception</div>
  <pre><code>next\n</code></pre>
</div>

The response depends on the installed handler.

=== "Text Mode"
    Example response:
    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception > Robot</div>
      <pre><code>1,3&#10;101.0,102.0,103.0,10.0,20.0,30.0</code></pre>
    </div>

    Interpretation:

    - the first number is the number of actionable results returned in this reply
    - the second number is the total number of detected objects considered for that cycle
    - the robot must then read exactly as many payload lines as declared by the first number

    In the example above, the robot must read one additional line after the summary line.

=== "JSON Mode"
    
    Example response:
    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">xPerception > Robot</div>
      <pre><code>{"status":"ok","objs":[{"obj_type":42,"obj_id":"1","actions":[{"id":7,"action":"pick_pose","position":[101.0,102.0,103.0],"rotation":[10.0,20.0,30.0]}]}]}</code></pre>
    </div>

    Notes:

    - The handler returns one JSON object per line
    - `objs` is empty when no actionable object is available
    - `rotation` follows the convention selected for the target robot integration: quaternion, Euler angles, or rotation matrix

## Runtime State Model

For robot-side logic, it is useful to treat the interface as having three practical states:

- `ready`: runtime mode is available and `next` can be called
- `calibrating`: calibration mode is active, so the robot should not request runtime detections
- connection closed or unavailable: the robot should retry or raise an integration fault according to cell policy

## Command Reference

| Command | Purpose | Text response | JSON response |
| --- | --- | --- | --- |
| `status` | Check whether the handler is ready or calibrating | `ready` or `calibrating` | `ready` or `calibrating` |
| `next` | Fetch the next actionable result from the pipeline | Summary line plus action line(s) | One JSON line |
| `calibrate` | Enter calibration mode | `ok` | `{"status":"ok"}` |

## Integration Rules

Keep the following rules in the robot controller implementation:

- send one command at a time and wait for the full reply before sending the next command
- always terminate outbound lines with `\n`
- in text mode, always read the summary line first, then read the declared number of payload lines
- do not call `next` while the system is calibrating
- treat the selected protocol mode as fixed for that deployment

## Starter Client Examples

The examples below intentionally use standard languages so they can be adapted to controller extensions, industrial PCs, or cell gateway services.

=== "Python"

    === "Text Mode"

        ```python
        import socket

        HOST = "192.168.1.50"
        PORT = 7777

        with socket.create_connection((HOST, PORT), timeout=5) as sock:
            file = sock.makefile("rwb")

            file.write(b"status\n")
            file.flush()
            print("status:", file.readline().decode().strip())

            file.write(b"next\n")
            file.flush()

            summary = file.readline().decode().strip()
            actionable, total = map(int, summary.split(","))
            print("summary:", actionable, total)

            for _ in range(actionable):
                action_line = file.readline().decode().strip()
                values = [float(v) for v in action_line.split(",")]
                print("pose:", values)
        ```

    === "JSON Mode"

        ```python
        import json
        import socket

        HOST = "192.168.1.50"
        PORT = 7777

        with socket.create_connection((HOST, PORT), timeout=5) as sock:
            file = sock.makefile("rwb")

            file.write(b"status\n")
            file.flush()
            print("status:", file.readline().decode().strip())

            file.write(b"next\n")
            file.flush()

            result = json.loads(file.readline().decode().strip())
            print(json.dumps(result, indent=2))
        ```

=== "C#"

    === "Text Mode"

        ```csharp
        using System;
        using System.IO;
        using System.Net.Sockets;

        var host = "192.168.1.50";
        var port = 7777;

        using var client = new TcpClient();
        client.Connect(host, port);

        using var stream = client.GetStream();
        using var reader = new StreamReader(stream);
        using var writer = new StreamWriter(stream) { AutoFlush = true };

        writer.WriteLine("status");
        Console.WriteLine($"status: {reader.ReadLine()}");

        writer.WriteLine("next");
        var summary = reader.ReadLine();
        Console.WriteLine($"summary: {summary}");

        var parts = summary!.Split(',');
        var actionable = int.Parse(parts[0]);
        for (var i = 0; i < actionable; i++)
        {
            var actionLine = reader.ReadLine();
            Console.WriteLine($"pose: {actionLine}");
        }
        ```

    === "JSON Mode"

        ```csharp
        using System;
        using System.IO;
        using System.Net.Sockets;
        using System.Text.Json;

        var host = "192.168.1.50";
        var port = 7777;

        using var client = new TcpClient();
        client.Connect(host, port);

        using var stream = client.GetStream();
        using var reader = new StreamReader(stream);
        using var writer = new StreamWriter(stream) { AutoFlush = true };

        writer.WriteLine("status");
        Console.WriteLine($"status: {reader.ReadLine()}");

        writer.WriteLine("next");
        var jsonLine = reader.ReadLine();
        using var doc = JsonDocument.Parse(jsonLine!);
        Console.WriteLine(doc.RootElement.ToString());
        ```

=== "C++"

    === "Text Mode"

        ```cpp
        #include <arpa/inet.h>
        #include <sys/socket.h>
        #include <unistd.h>

        #include <cstring>
        #include <iostream>
        #include <string>

        std::string readLine(int sock) {
          std::string line;
          char ch = '\0';
          while (recv(sock, &ch, 1, 0) == 1) {
            if (ch == '\n') break;
            line.push_back(ch);
          }
          return line;
        }

        int main() {
          const char* host = "192.168.1.50";
          const int port = 7777;

          int sock = socket(AF_INET, SOCK_STREAM, 0);

          sockaddr_in addr{};
          addr.sin_family = AF_INET;
          addr.sin_port = htons(port);
          inet_pton(AF_INET, host, &addr.sin_addr);

          if (connect(sock, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
            std::cerr << "connect failed\n";
            return 1;
          }

          send(sock, "status\n", 7, 0);
          std::cout << "status: " << readLine(sock) << std::endl;

          send(sock, "next\n", 5, 0);
          std::string summary = readLine(sock);
          std::cout << "summary: " << summary << std::endl;

          close(sock);
          return 0;
        }
        ```

    === "JSON Mode"

        ```cpp
        // Transport is identical to text mode.
        // After sending "next\n", read one full line and parse it as JSON
        // with your preferred library, for example nlohmann/json or RapidJSON.
        ```

## Practical Notes

- If you need a manufacturer-specific adapter or another communication protocol, [contact us](mailto:info@xperception.ai)
