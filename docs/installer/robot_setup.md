# Robot Setup

FreeZe currently supports robot integration over `TCP`, with two output modalities:

- `tcp-text`: line-based plain text messages
- `tcp-json`: line-based JSON messages

You choose the preferred modality during installation. In the current implementation, the selected output handler fixes the protocol for that deployment, so switching between text and JSON means deploying the corresponding handler rather than negotiating a new mode on the same socket.

If your robot or controller requires a different communication style, additional modalities can be added in the same spirit as vendor-specific hardware support described on [Hardware specs](hardware_specs.md).

## Connection Model

The robot side should acts as the `TCP client` and connects to the FreeZe output handler, which acts as the `TCP server`, by default the port is configured on the `7777`.

The socket contract is line-delimited:

- Commands sent by the robot must end with `\n`
- Responses from FreeZe also end with `\n` in text mode returns one or more plain-text lines, JSON mode instead returns one JSON object per line for result payloads

!!! note
    The transport content is the same for both handlers. The only difference is the payload format.

## Choosing The Protocol

| Mode       | Best when                                      | Response style       |
| ---------- | ---------------------------------------------- | -------------------- |
| `tcp-text` | The robot side prefers simple string parsing   | CSV-like lines.      |
| `tcp-json` | The robot side already uses structured parsing | JSON object per line |

Operationally, both handlers are trigger through the same commands:

- `status`
- `next`
- `calibrate`

The commands are send as plain text both for `tcp-text` and `tcp-json`. Details regarding the `calibrate` command are available in [self-calibration section](self_calibration.md)

## Communication Lifecycle

### 1. Open the socket

Connect from the robot side to:

```text
connect <freeze-host-ip>:7777
```

!!! warning
    Make sure the robot controller, gateway PC, or industrial IPC can reach the FreeZe host on `TCP 7777`.

### 2. Optionally check readiness

<div class="socket-message socket-message--send">
  <div class="socket-message__title">Robot > FreeZe</div>
  <pre><code>status\n</code></pre>
</div>

Both in `tcp-json` and `tcp-text` modes:
<div class="socket-message socket-message--receive">
  <div class="socket-message__title">FreeZe > Robot</div>
  <pre><code>ready\n</code></pre>
</div>

While during calibration it return:
<div class="socket-message socket-message--receive">
  <div class="socket-message__title">FreeZe > Robot</div>
  <pre><code>calibrating\n</code></pre>
</div>


### 3. Request the next detection result

<div class="socket-message socket-message--send">
  <div class="socket-message__title">Robot > FreeZe</div>
  <pre><code>next\n</code></pre>
</div>

The response depends on the installed handler.

=== "Text Mode"
    Example response:
    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">FreeZe > Robot</div>
      <pre><code>1,3&#10;101.0,102.0,103.0,10.0,20.0,30.0</code></pre>
    </div>

    The first element in the line indicate the number of actions returned, the second the total number of objects.
    Each of the following line is one action payload. Major detail regarding the format are available inside [the skill overview](skills/overview.md) page.

=== "JSON Mode"
    
    Example response:
    <div class="socket-message socket-message--receive">
      <div class="socket-message__title">FreeZe > Robot</div>
      <pre><code>{"status":"ok","objs":[{"obj_type":42,"obj_id":"1","actions":[{"id":7,"action":"pick_pose","position":[101.0,102.0,103.0],"rotation":[10.0,20.0,30.0]}]}]}</code></pre>
    </div>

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


