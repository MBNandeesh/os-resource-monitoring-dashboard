# OS Resource Monitoring Dashboard

## 1. Project Title

**OS Resource Monitoring Dashboard** — a local, read-only web dashboard that displays the real CPU, memory, disk, network, process and operating-system metrics of the computer on which it runs.

Academic mini project built with **Python 3, Flask, psutil, HTML, CSS, vanilla JavaScript and HTML Canvas**.

---

## 2. Abstract

System monitoring tools such as Task Manager or Activity Monitor show how a computer is behaving, but building one demonstrates how an operating system exposes resource information and how a web application can present live data. This project implements a small local dashboard that samples real metrics from the host machine using the Python library **psutil** and serves them through a Flask REST endpoint, `/api/metrics`.

The browser polls that endpoint every two seconds and updates CPU, RAM, disk, network, process and system-information panels without reloading the page. CPU and RAM history are drawn on HTML Canvas charts; disk partitions and the top ten memory-consuming processes are shown in tables. Disk and network speeds are calculated from changes in cumulative operating-system counters over elapsed time, so no value is simulated or hardcoded. The application is read-only: it does not terminate processes or change system settings.

---

## 3. Introduction

Every modern operating system continuously tracks how much processor time is used, how memory is allocated, how much storage is occupied, how many bytes travel over the network, and which processes are running. These counters are exposed through system calls and platform APIs. Python's **psutil** library provides a portable interface to those counters on Windows, Linux and macOS.

This project wraps psutil in a **Flask** web application. Flask serves one HTML dashboard and one JSON API. The dashboard is deliberately simple: no database, no build tools, no external chart library and no CDN assets. The browser uses `fetch()` to request metrics and plain JavaScript to update the DOM and redraw two Canvas charts. It therefore remains easy to read, demonstrate and explain in a college viva.

The project **monitors** resources; it does not implement CPU scheduling algorithms, memory allocation algorithms or process management policies.

---

## 4. Problem Statement

Operating-system resource data is usually available only through platform-specific tools or APIs. Students and general users often need a single, understandable view of CPU, memory, disk, network and process activity without installing heavyweight monitoring software.

The problem addressed is:

> How can a small, dependency-light application on a local computer collect genuine operating-system metrics, expose them through a standard web interface, and visualise them in real time, while remaining safe, cross-platform where possible, and simple enough to understand?

The solution must avoid mock data, remain read-only, run locally on `127.0.0.1`, and degrade gracefully when a metric or permission is unavailable.

---

## 5. Objectives

1. Collect actual CPU utilization, core counts and frequency when the operating system exposes it.
2. Display total, used and available RAM with a correct utilization percentage.
3. List accessible disk partitions with total, used and free space, plus system disk read/write throughput.
4. Show current network download/upload speed and lifetime received/sent bytes.
5. Display the top ten processes by memory usage with PID, CPU percentage and memory percentage.
6. Present operating-system name/version, hostname, architecture, uptime and scheduling-related kernel activity.
7. Expose all metrics as valid JSON at `GET /api/metrics`.
8. Refresh the dashboard automatically every two seconds without a page reload.
9. Draw CPU and RAM history charts with the HTML Canvas API.
10. Handle inaccessible disks, protected processes and unsupported metrics without crashing.
11. Keep the project small, readable and free of external frontend dependencies.

---

## 6. Hardware and Software Requirements

### Hardware

| Component | Minimum | Recommended |
|---|---|---|
| Processor | x86-64 or ARM64, dual-core | Intel Core i3 / AMD Ryzen 3 or better |
| RAM | 4 GB | 8 GB or more |
| Free disk space | 150 MB (Python + virtual environment) | 300 MB |
| Display | 1024 × 768 | 1280 × 720 or larger |
| Network | Not required (works offline) | — |

### Software

| Requirement | Details |
|---|---|
| Operating system | Windows 10/11, Linux, or macOS. Tested on **Windows 11**. |
| Python | **3.9 or newer**; tested with **Python 3.12.10** |
| Flask | 3.0 or newer; tested with **3.1.3** |
| psutil | 5.9 or newer; tested with **7.2.2** |
| Web browser | Chrome, Edge, Firefox or Safari (modern version) |
| Gunicorn (Render only) | 21.2 or newer; Linux WSGI server for the hosted deployment |
| Other | No database, Node.js, React, CDN or internet connection required |

---

## 7. Technology Stack

| Layer | Technology | Role |
|---|---|---|
| Language | Python 3 | Metric collection and server logic |
| Web framework | Flask | Serves the page and the JSON API |
| System library | psutil | Cross-platform access to OS resource counters |
| Markup | HTML5 | Dashboard structure |
| Styling | CSS3 | Dark green/black/grey responsive theme |
| Client logic | Vanilla JavaScript (ES6) | Polling, DOM updates, formatting, charts |
| Charts | HTML Canvas 2D | CPU and RAM history graphs |
| Communication | REST / JSON over HTTP | `GET /api/metrics` |
| Local server | Flask development server | Binds to `127.0.0.1` only |
| Hosted server | Gunicorn (Linux/Render) | WSGI server for the deployed instance |

No frontend framework, chart library, database or authentication system is used.

---

## 8. System Architecture

```text
┌──────────────────────────── Browser ─────────────────────────────┐
│  index.html + style.css + app.js                                  │
│  fetch("/api/metrics") every 2 s → update DOM → redraw Canvas     │
└───────────────────────────────┬───────────────────────────────────┘
                                │ HTTP GET /api/metrics
                                │ JSON, Cache-Control: no-store
┌───────────────────────────────▼───────────────────────────────────┐
│  Flask application — app.py                                       │
│  GET /              → renders templates/index.html                │
│  GET /api/metrics   → returns monitor.collect() as JSON           │
└───────────────────────────────┬───────────────────────────────────┘
                                │ Python calls
┌───────────────────────────────▼───────────────────────────────────┐
│  SystemMonitor — monitor.py                                       │
│  CPU · RAM · partitions · disk I/O · network · processes ·        │
│  scheduling counters · system information                         │
│  Keeps the previous counter snapshot to compute rates             │
└───────────────────────────────┬───────────────────────────────────┘
                                │ psutil / platform / socket
┌───────────────────────────────▼───────────────────────────────────┐
│  Operating system and hardware                                    │
│  CPU times, memory, filesystems, disk counters, NIC counters,     │
│  process table, uptime, hostname, architecture                    │
└───────────────────────────────────────────────────────────────────┘
```

### Data flow

1. The browser loads the static dashboard once.
2. `app.js` requests `/api/metrics`.
3. Flask calls `SystemMonitor.collect()` inside a thread lock.
4. The collector reads psutil counters, calculates rates from the previous snapshot, and returns a dictionary.
5. Flask serialises it with `jsonify`.
6. The browser formats values, updates cards/tables, appends CPU and RAM history points, and redraws the Canvas charts.
7. The cycle repeats every two seconds; the page is never reloaded.

### Project structure

```text
os-resource-monitor/
├── .gitignore             # virtualenv, cache and secret exclusions
├── app.py                 # Flask routes
├── monitor.py             # psutil metric collection and rate math
├── requirements.txt       # Flask, psutil, Gunicorn (Linux/Render)
├── render.yaml            # Render Blueprint (free plan, Singapore)
├── README.md
├── VIVA_PREPARATION.md
├── templates/
│   └── index.html
└── static/
    ├── app.js             # polling, rendering, Canvas charts
    └── style.css          # responsive dark theme
```

---

## 9. Module Descriptions

### `monitor.py` — SystemMonitor

| Method | Purpose |
|---|---|
| `_cpu()` | Overall and per-core CPU percentages, physical/logical core counts, CPU brand/vendor, frequency when available, user/system/idle split |
| `_cpu_usage()` | Computes CPU percentages by comparing cumulative `psutil.cpu_times()` snapshots |
| `_memory()` | Total, used and available physical RAM and utilization percentage |
| `_partitions()` | Enumerates mounted partitions and skips volumes that cannot be read |
| `_disk()` | Aggregates partition capacity and computes read/write bytes per second |
| `_network()` | Computes download/upload bytes per second and lifetime byte totals |
| `_processes()` | Scans processes, sorts by memory, returns the top ten with CPU percentage, plus process and thread counts |
| `_scheduling()` | Context switches, interrupts, system calls, load average (where supported) and process/thread totals |
| `_system()` | OS name/version, platform string, hostname, architecture, uptime and boot time |
| `collect()` | Combines every module into one JSON-serialisable snapshot |

Every collector is wrapped in defensive `try/except` blocks so a single unavailable metric does not fail the whole request. Counter state is protected by a `threading.Lock` because Flask handles requests in worker threads.

### `app.py`

- Creates the Flask application and a single `SystemMonitor` instance.
- `GET /` renders `templates/index.html`.
- `GET /api/metrics` returns JSON with `Cache-Control: no-store`.
- Returns JSON for 404 and 500 errors.
- Runs on `host="127.0.0.1"`, port 5000 by default (overridable with `PORT`).

### `templates/index.html`

Defines the dashboard regions: metric cards, history charts, disk partitions table, top-processes table, system information and processor/scheduling details.

### `static/app.js`

- Polls `/api/metrics` every two seconds.
- Formats bytes, rates, percentages, frequencies and uptime.
- Updates every panel in place.
- Keeps the last 60 CPU and RAM samples and redraws both Canvas charts.
- Shows a loading overlay on first load and an error banner if the API fails, then retries automatically.

### `static/style.css`

Responsive green/black/grey dark theme; CSS Grid for cards and sections; breakpoints for tablet and mobile; horizontally scrollable tables on narrow screens.

---

## 10. Working Methodology

1. **Startup** — the user starts `app.py`. Flask serves the page on loopback. `SystemMonitor` records baseline CPU-time counters and primes per-process CPU sampling.
2. **Collection** — on each request the monitor reads CPU times, virtual memory, disk partitions, disk I/O counters, network counters, the process table, kernel scheduling counters and system information.
3. **Rate calculation** — disk and network speeds are derived from cumulative byte counters:
   `speed = (current_counter − previous_counter) / elapsed_seconds`.
   The first request has no previous counter, so those speeds are returned as `null`.
4. **CPU calculation** — overall CPU percentage is computed from the change in total CPU time versus idle time between two snapshots; per-core values use per-CPU times.
5. **Process ranking** — processes are sorted by `memory_percent` and only the top ten are returned; CPU percentage is queried for those ten to avoid scanning every process for every field.
6. **Serialisation** — Flask converts the snapshot to JSON, which the browser fetches without caching.
7. **Presentation** — JavaScript updates text, bars, tables and Canvas charts. A loading overlay is shown until the first successful response; an error banner appears if the server cannot be reached.
8. **Repetition** — the next request is scheduled two seconds after the previous request started, so slow responses do not double the refresh interval.
9. **Failure handling** — inaccessible partitions are skipped, unreadable or terminated processes are ignored, and missing metrics become `null` and display as “—”.

The dashboard never writes to the system and has no process-control endpoints.

---

## 11. Installation Instructions

Open a terminal in the project folder (`os-resource-monitor`).

### Windows (PowerShell or Git Bash)

```bash
cd os-resource-monitor
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

### macOS / Linux

```bash
cd os-resource-monitor
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

A virtual environment is recommended but optional. Local development needs only `Flask` and `psutil`; Gunicorn is installed automatically on the Linux/Render deployment and is skipped on Windows because it cannot run there. No system-wide packages or administrator rights are required.

---

## 12. Execution Instructions

With the virtual environment active:

```bash
python app.py
```

Open the displayed address in a browser:

```text
http://127.0.0.1:5000
```

- The server binds **only to `127.0.0.1`** and cannot be reached from other machines.
- To use another port: `PORT=5050 python app.py` (PowerShell: `$env:PORT=5050; python app.py`).
- Stop the server with `Ctrl + C`.
- Keep the terminal open while using the dashboard.

### Deploying to Render

The repository includes `render.yaml`, a Render Blueprint with:

- runtime: Python, free plan, Singapore region
- build command: `pip install -r requirements.txt`
- start command: `gunicorn app:app --bind 0.0.0.0:$PORT`
- health check: `/`
- automatic deploys from the `main` branch

In Render, create a new **Blueprint** and select this repository. Render reads `render.yaml` and builds the service. No environment variables or secrets are required. Flask's own server is used only for local development; Gunicorn serves the deployed app on Linux.

**Important:** a hosted deployment measures the **Render container**, not your laptop. CPU, RAM, disk, network, process, hostname and uptime values describe the Linux instance running the app (its vCPU, memory limit, ephemeral filesystem and network), and will differ from the figures shown locally. The dashboard remains read-only and does not control the host.

---

## 13. Expected Dashboard Output

The dashboard uses a dark green, black and grey theme and updates automatically.

| Section | Output |
|---|---|
| Header | Hostname, live/offline status, latest update time, manual refresh button |
| CPU card | Utilization %, progress bar, physical cores, logical cores, current frequency |
| Memory card | Utilization %, progress bar, total / used / available RAM |
| Disk card | Aggregate used %, total / used / free space, system read/write speed |
| Network card | Download speed, upload speed, total bytes received and sent |
| Performance history | CPU and RAM line/area charts covering the last 60 samples (about 2 minutes) |
| Disk partitions | Device, mount point, file system, total/used/free, usage bar per partition |
| Top processes | Rank, process name, PID, CPU %, memory %, top ten by memory |
| System information | OS name/version, platform string, hostname, uptime, boot time |
| Scheduling & processor | CPU model/vendor, architecture, cores, clock, load average (where supported), process/thread counts, context switches, interrupts, system calls, user/system/idle CPU split, per-core utilization bars |

On the test machine the processor card showed *13th Gen Intel(R) Core(TM) i5-13420H*, Windows 11, 8 physical/12 logical cores and two NTFS partitions. These values are examples; another computer will show its own real hardware.

### API response shape (abridged; values change every sample)

```json
{
  "timestamp": 1730000000000,
  "cpu": {
    "percent": 23.4,
    "physical_cores": 8,
    "logical_cores": 12,
    "frequency_mhz": 2100.0,
    "per_core": [18.0, 25.5],
    "times_percent": {"user": 14.2, "system": 7.1, "idle": 78.7, "iowait": null}
  },
  "memory": {"total": 16852574208, "used": 9000000000, "available": 7000000000, "percent": 53.4},
  "disk": {"total": 510744584192, "used": 276000000000, "free": 234000000000, "percent": 54.0, "read_speed": 0.0, "write_speed": 113874.0},
  "partitions": [{"device": "C:\\", "mountpoint": "C:\\", "fstype": "NTFS", "total": 301029388288, "used": 268735463424, "free": 32293924864, "percent": 89.3}],
  "network": {"download_speed": 16150.0, "upload_speed": 8785.0, "bytes_recv": 275831758, "bytes_sent": 30016459},
  "scheduling": {"load_avg": null, "load_supported": false, "process_count": 255, "thread_count": 3766, "context_switches": 72665647, "interrupts": 50331993, "syscalls": 262939175},
  "processes": [{"pid": 3052, "name": "MemCompression", "cpu_percent": 0.0, "memory_percent": 5.7}],
  "system": {"os_name": "Windows", "os_release": "11", "os_version": "10.0.26300", "platform": "Windows-11-10.0.26300-SP0", "hostname": "nandeesh", "architecture": "AMD64", "architecture_label": "x86-64 (64-bit)", "uptime_seconds": 4800, "boot_time": "2026-12-01T15:38:20+00:00"}
}
```

---

## 14. Advantages

1. **Real data only** — every value comes from the host OS through psutil; there are no simulated or hardcoded metrics.
2. **Lightweight** — a small Flask/psutil dependency set locally (Gunicorn only on Linux/Render); no database, Node.js, build step or CDN; works offline.
3. **Clear separation** — collection (`monitor.py`), HTTP layer (`app.py`) and presentation (`templates/`, `static/`) are independent.
4. **Safe** — binds to loopback, read-only, no process termination or administrative actions.
5. **Resilient** — inaccessible partitions, protected processes, transient process exits and missing metrics are handled without crashing.
6. **Real-time visualisation** — automatic two-second refresh and Canvas history charts without page reloads.
7. **Responsive** — usable on desktop and mobile; tables scroll horizontally on small screens.
8. **Educational** — demonstrates REST APIs, JSON, polling, Canvas drawing, OS counters and rate calculation in one small codebase.
9. **Beginner-friendly** — plain HTML/CSS/JavaScript and a single Flask file; easy to explain and extend.

---

## 15. Limitations

- **Read-only monitoring** — no CPU scheduling, memory allocation or process management policy is implemented, and no process can be terminated.
- **Sampling, not continuous tracing** — values are snapshots every two seconds; short spikes between samples can be missed.
- **No historical database** — only the last 60 samples (about two minutes) are kept in browser memory; history is lost on refresh.
- **Top ten only** — the process table intentionally limits output to the ten largest processes by memory.
- **Per-process CPU semantics** — psutil process CPU percentages can exceed 100% on multi-core systems (one fully used core = 100%); a newly seen process may show 0.0% until its next sample.
- **System-wide aggregates** — disk I/O and network counters are summed across devices/interfaces; the dashboard does not show per-disk or per-interface rates.
- **Windows load average** — Windows exposes no native load average; psutil's emulation reported only zeros under load, so the dashboard labels it as not provided on Windows.
- **Optional metrics** — CPU frequency, disk I/O counters, system calls and software interrupts are not available on every OS; they show as “—” or `null`.
- **First sample** — disk and network speeds are `null` on the first request because no previous counter exists.
- **Local development server** — Flask's built-in server is intended for local use, not production deployment.
- **No authentication or remote access** — by design, the local app binds to `127.0.0.1`; it is a single-user local tool. A Render deployment is a separate public instance managed by the hosting platform.
- **Hosted metrics differ** — a Render deployment reports the container's resources, not the user's computer.
- **Platform coverage** — tested on Windows 11; Linux/macOS code paths exist through psutil but were not exercised in this submission (the Render runtime is Linux).

---

## 16. Future Enhancements

These are ideas only; none are implemented in the current version.

1. Persist periodic samples in SQLite or CSV for long-term history and export.
2. Add configurable sampling intervals and pause/resume controls.
3. Provide per-disk and per-network-interface breakdowns.
4. Add threshold-based alerts or notifications for CPU, memory and disk usage.
5. Support WebSocket/Server-Sent Events to push updates instead of polling.
6. Add user-selectable chart ranges and process sorting/filtering.
7. Package the app as a standalone executable for non-Python users.
8. Offer a light theme and accessibility improvements.
9. Add optional authentication if the dashboard is ever exposed beyond loopback.
10. Extend automated tests across Linux and macOS.

---

## 17. Conclusion

The OS Resource Monitoring Dashboard demonstrates that a small Python application can collect genuine operating-system metrics, serve them through a clean REST API, and present them in a responsive real-time interface without a database or heavy frontend framework. CPU, memory, disk, network, process and system information are sampled from psutil, and disk/network throughput is derived correctly from cumulative counters.

The project meets its objective of being an accurate, safe and understandable local monitoring tool. It also documents a clear boundary: it observes the effects of scheduling and memory management but does not implement those operating-system algorithms. The modular structure and simple technology stack make it suitable for a college mini project and a straightforward path for future enhancements.
