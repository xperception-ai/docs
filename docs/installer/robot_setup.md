# Robot Setup

FreeZe currently supports robot integration over `TCP`, with two output modalities:

- `tcp-text`: line-based plain text messages
- `tcp-json`: line-based JSON messages

You choose the preferred modality during installation. In the current implementation, the selected output handler fixes the protocol for that deployment, so switching between text and JSON means deploying the corresponding handler rather than negotiating a new mode on the same socket.

If your robot or controller requires a different communication style, additional modalities can be added in the same spirit as vendor-specific hardware support described on [Hardware specs](hardware_specs.md).

## Connection Model

The robot side acts as the `TCP client` and connects to the FreeZe output handler, which acts as the `TCP server`.

- Robot/output TCP endpoint: `7777`
- Health endpoint: `48081`
- Default robot bind address: `0.0.0.0`

The socket contract is line-delimited:

- Commands sent by the robot must end with `\n`
- Responses from FreeZe also end with `\n`
- Text mode returns one or more plain-text lines
- JSON mode returns one JSON object per line for result payloads

!!! note
    The transport is the same for both handlers. The only difference is the payload format.

## Choosing The Protocol

| Mode | Best when | Request style | Response style | Default rotation output |
| --- | --- | --- | --- | --- |
| `tcp-text` | The robot side prefers simple string parsing | Plain text commands such as `next` | CSV-like lines | Euler angles in degrees |
| `tcp-json` | The robot side already uses structured parsing | Plain text commands such as `next`, plus JSON during calibration | JSON object per line | Quaternion |

Operationally, both handlers expose the same commands:

- `status`
- `next`
- `calibrate`

## Network Requirements

Make sure the robot controller, gateway PC, or industrial IPC can reach the FreeZe host on `TCP 7777`.

- If the robot initiates the connection directly, allow outbound `TCP 7777` from the robot network.
- If a firewall is present on the FreeZe host, allow inbound `TCP 7777`.
- Keep `TCP 48081` available for local health monitoring.

## Communication Lifecycle

### 1. Open the socket

Connect from the robot side to:

```text
<freeze-host-ip>:7777
```

### 2. Optionally check readiness

Send:

```text
status
```

Response in both modes:

```text
ready
```

or:

```text
calibrating
```

### 3. Request the next detection result

Send:

```text
next
```

The response depends on the installed handler.

=== "Text Mode"

    Example response:

    ```text
    1,3
    101.0,102.0,103.0,10.0,20.0,30.0
    ```

    Interpretation:

    - First line: `actionable_objects,total_detected_objects`
    - Each following line: one action payload
    - For a pick pose this is typically `x,y,z,rx,ry,rz`
    - If multiple actionable objects are returned, multiple action lines follow

=== "JSON Mode"

    Example response:

    ```json
    {"status":"ok","objs":[{"obj_type":42,"obj_id":"1","actions":[{"id":7,"action":"pick_pose","position":[101.0,102.0,103.0],"rotation":[10.0,20.0,30.0]}]}]}
    ```

    Notes:

    - The handler returns one JSON object on one line
    - `objs` is empty when no actionable object is available
    - Depending on configuration, `rotation` may be quaternion, Euler angles, or a rotation matrix

## Command Reference

| Command | Purpose | Text response | JSON response |
| --- | --- | --- | --- |
| `status` | Check whether the handler is ready or calibrating | `ready` or `calibrating` | `ready` or `calibrating` |
| `next` | Fetch the next actionable result from the pipeline | Summary line plus action line(s) | One JSON line |
| `calibrate` | Enter calibration mode | `ok` | `{"status":"ok"}` |

### Calibration Mode

After sending `calibrate`, the handler expects calibration samples instead of `next`.

Recommended stop commands:

- Text mode: send `stop`
- JSON mode: send `{"status":"stop"}`

During calibration, the exact pose payload depends on the configured rotation representation. The current handlers accept, among others:

- Position only: `x,y,z`
- Position plus Euler angles
- Position plus quaternion
- Homogeneous transform matrix

In JSON mode, a structured payload such as the following is also accepted:

```json
{"status":"continue","tool_position":[0.1,0.2,0.3],"tool_quaternion":[0.0,0.0,0.0,1.0]}
```

When calibration stops, JSON mode can also return a `calibration_matrix`. Self-calibration documentation will be expanded on [Self calibration](self_calibration.md).

## Manufacturer Deployment Patterns

The socket contract is vendor-agnostic. What changes by manufacturer is usually where the TCP client runs: directly on the controller, in a vendor runtime, or on a companion PC connected to the robot network.

=== "Universal Robots"

    Typical pattern:

    - Run the TCP client inside a URCap-side service, daemon, or companion IPC
    - Connect to the FreeZe host on port `7777`
    - Parse the returned pose and pass it into the robot program

    ```text
    UR controller or IPC  --->  FreeZe host:7777
    ```

=== "ABB"

    Typical pattern:

    - Run the TCP client in a PC SDK application, edge service, or controller-supported socket task
    - Forward the parsed pose into RAPID-side motion logic

    ```text
    ABB controller / gateway PC  --->  FreeZe host:7777
    ```

=== "FANUC"

    Typical pattern:

    - Use a companion PC or controller-side networking option
    - Keep the TCP session open and request `next` only when the cell is ready for a new pick

    ```text
    FANUC companion service  --->  FreeZe host:7777
    ```

=== "KUKA"

    Typical pattern:

    - Run the client in an IPC, KUKA-side service, or external application
    - Convert the received pose into the frame representation used by your KRL workflow

    ```text
    KUKA IPC / external app  --->  FreeZe host:7777
    ```

=== "Other"

    Any robot brand can integrate as long as it can open a TCP socket and parse either text lines or JSON lines. When direct controller programming is restrictive, the usual approach is to place a small gateway service on an industrial PC.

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

- Keep the TCP connection open if your robot workflow repeatedly requests `next`.
- Request `next` only when the robot is ready to consume a new target.
- In text mode, expect multiple lines after one `next` command.
- In JSON mode, `status` is still plain text even though result payloads are JSON.
- If you need a manufacturer-specific adapter or another communication protocol, contact us so it can be added cleanly at installation time.
