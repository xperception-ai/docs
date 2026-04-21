# Hardware Specifications

This page summarizes the hardware and platform requirements for running FreeZe. In the bundled version, the provided hardware already exceeds these specifications.

## Baseline Host Requirements

### Operating system

- Ubuntu Linux 24.04 or later is required.

### CPU and RAM

- Minimum: 64-bit CPU with architecture `x86_64`/`amd64` or `aarch64`/`arm64`.
- Recommended: at least 6 physical cores.
- Minimum memory: at least `16 GB` of RAM.
- Recommended with heavier cameras, including ZED, RealSense, and MechMind: `24 GB` or more.

### GPU

- At least 1 dedicated NVIDIA GPU with CUDA 13.0 support is required.
- In the basic version, at least `18 GB` of VRAM is required.

### Storage

- Minimum persistent storage available: at least `80 GB` free.

### Motherboard requirements

The motherboard or platform should include TPM 2.0 support.

## BIOS setup

- CPU virtualization support is required, including Intel VT-x/VT-d or AMD-V/IOMMU.
- Consult your hardware or motherboard BIOS guide to understand how to enable these options.

## Network and Connectivity

### Local service ports and sockets

The local firewall should allow the required FreeZe traffic:

- Dashboard TLS endpoint: `8443`
- Robot/output TCP server: `7777`

- Local firewall rules must permit inbound connection from the robot on port `7777` and outbound connection on port `8443`.

### Internet access

- Recommended for normal deployment.
- If you need fully offline flow [contact us](mailto:info@xperception.ai).

## Camera-Specific Host Requirements

Currently, we support cameras from the following manufacturers:

- Intel RealSense
- Stereolabs ZED
- Photoneo
- MechMind

If your camera is not in this list, [contact us](mailto:info@xperception.ai) and we can evaluate its addition together.
