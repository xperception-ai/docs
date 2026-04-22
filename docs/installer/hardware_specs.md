# Hardware Specifications

This page summarizes the minimum host requirements for running xPerception and the checks an installer should complete before starting robot integration.

If xPerception is delivered as a bundled appliance, the supplied hardware already exceeds these specifications. If you are deploying on your own host, treat the items marked as required as blocking conditions.

## Pre-Installation Checklist

Before commissioning the system, confirm all of the following:

- the host runs a supported Ubuntu release
- the host has a supported CPU architecture and enough RAM
- an NVIDIA GPU is present and meets the VRAM requirement
- at least `80 GB` of persistent free storage is available
- BIOS virtualization is enabled
- the robot or gateway can reach the xPerception host on `TCP 7777`
- the site network allows outbound access on `TCP 8443` if cloud-connected operation is expected

## Baseline Host Requirements

### Operating system

- Ubuntu Linux 24.04 or later is required.

### CPU and RAM

- Minimum: a 64-bit CPU with `x86_64`/`amd64` or `aarch64`/`arm64` architecture.
- Recommended: at least 6 physical cores.
- Minimum memory: at least `16 GB` of RAM.
- Recommended with heavier cameras, including ZED, RealSense, and MechMind: `24 GB` or more.

### GPU

- At least one dedicated NVIDIA GPU with CUDA 13.0 support is required.
- In the basic version, at least `18 GB` of VRAM is required.

!!! note
    If a site uses a camera pipeline than the basic version, the final GPU requirement may be higher than the minimum listed here.

### Storage

- Minimum available persistent storage: at least `80 GB` free.

### Motherboard requirements

The motherboard or platform should include TPM 2.0 support.

## BIOS setup

- CPU virtualization support is required, including Intel VT-x/VT-d or AMD-V/IOMMU.
- Consult your hardware or motherboard BIOS guide to understand how to enable these options.

## Network and Connectivity

### Local service ports and sockets

The local firewall should allow the required xPerception traffic:

- Dashboard TLS endpoint: `8443` outbound from the xPerception host
- Robot/output TCP server: `7777` inbound to the xPerception host

In practical terms:

- the robot controller, industrial PC, or gateway must be able to open a TCP connection to the xPerception host on port `7777`
- the xPerception host must be able to reach external services on port `8443` when internet-backed deployment is used

### Internet access

- Recommended for normal deployment.
- If you need a fully offline workflow, [contact us](mailto:info@xperception.ai).

## Camera-Specific Host Requirements

Currently, we support cameras from the following manufacturers:

- Intel RealSense
- Stereolabs ZED
- Photoneo
- MechMind

If your camera is not on this list, [contact us](mailto:info@xperception.ai) and we can evaluate whether it can be added.
