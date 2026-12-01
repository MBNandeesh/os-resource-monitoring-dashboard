# Viva Preparation — OS Resource Monitoring Dashboard

This document contains 15 likely college viva questions with beginner-friendly but technically correct answers, plus a short formula reference. The project **monitors** operating-system resources; it does **not** implement CPU scheduling algorithms, memory allocation algorithms or process management policies.

---

## Q1. What is the OS Resource Monitoring Dashboard and what problem does it solve?

**Answer:** It is a local web application that reads the real resource usage of the computer it runs on and displays it in a browser dashboard.

It solves the problem of viewing CPU, RAM, disk, network, process and system information in one simple interface without installing heavy monitoring software. The backend uses Python and psutil to read operating-system counters, and the frontend refreshes the data every two seconds. It is read-only: it does not control processes or change any system setting.

---

## Q2. Explain the architecture and data flow of the project.

**Answer:** The project has four layers:

1. **Operating system** — maintains CPU times, memory statistics, filesystem usage, disk and network counters, and the process table.
2. **psutil** — a Python library that reads those OS counters through platform APIs.
3. **Flask backend** — `app.py` serves the dashboard page and exposes `GET /api/metrics`, which returns a JSON snapshot produced by `monitor.py`.
4. **Browser frontend** — `index.html`, `style.css` and `app.js` fetch the JSON, update the DOM and draw Canvas charts.

The flow is:

```text
OS counters → psutil → SystemMonitor.collect() → Flask /api/metrics → JSON
→ JavaScript fetch → DOM + Canvas → repeat every 2 seconds
```

The browser requests data; the server does not push it. The page is loaded once and never reloaded during normal operation.

---

## Q3. Why did you choose Flask, psutil and vanilla JavaScript instead of larger frameworks?

**Answer:**

- **Flask** is a small Python web framework. Two routes and JSON responses are enough for this project, so a full-stack framework would add unnecessary complexity.
- **psutil** is cross-platform and already handles the differences between Windows, Linux and macOS system APIs. Reimplementing those calls would be error-prone.
- **Vanilla JavaScript** with the Fetch API and Canvas keeps the frontend dependency-free and easy to explain. React, Node.js, a database and external chart libraries are not required.
- The project runs offline and installs only two Python packages.

---

## Q4. What is psutil, and how does it collect operating-system information?

**Answer:** psutil (Python System and Process Utilities) is a third-party Python library that provides a consistent interface to operating-system resource information.

Internally, psutil calls the native facilities of each platform:

- On **Windows**, it uses Win32 APIs to read system times, memory status, disk space and I/O counters, network interface statistics, and per-process information.
- On **Linux**, it reads files such as `/proc/stat`, `/proc/meminfo`, `/proc/diskstats`, `/proc/net/dev` and `/proc/<pid>/...`, and uses system calls.
- On **macOS**, it uses system facilities such as `sysctl` and process APIs.

psutil converts platform-specific values into common Python objects (`cpu_times()`, `virtual_memory()`, `disk_io_counters()`, `net_io_counters()`, `process_iter()`, and so on). Some operations require permission; psutil raises exceptions such as `AccessDenied` or `NoSuchProcess`, which this project catches and skips.

psutil does not create the data itself — it reads what the kernel and hardware already track.

---

## Q5. Explain CPU utilization. How does the dashboard calculate it, and what are cores and frequency?

**Answer:** **CPU utilization** is the fraction of processor time spent doing work rather than being idle. A value of 100% means all logical CPUs were busy during the measurement interval.

The dashboard reads cumulative CPU times with `psutil.cpu_times()`. Between two samples:

```text
total_time = sum of all CPU time fields in the current sample
            − sum of all CPU time fields in the previous sample
idle_time  = current idle − previous idle
busy_time  = total_time − idle_time
CPU %      = busy_time / total_time × 100
```

Per-core percentages are calculated the same way from `psutil.cpu_times(percpu=True)`. The first dashboard sample after startup shows “—” until two snapshots exist.

- **Physical cores** are independent processing units on the chip (`psutil.cpu_count(logical=False)`).
- **Logical cores** include hardware threads (for example Intel Hyper-Threading), so 8 physical cores can appear as 12 or 16 logical processors (`psutil.cpu_count(logical=True)`).
- **CPU frequency** is the clock rate reported by the OS (`psutil.cpu_freq()`). It may be unavailable on some virtual machines or drivers, in which case the dashboard shows “—”.

The project only **observes** CPU usage. It does not implement a CPU scheduling algorithm.

---

## Q6. Explain RAM utilization and virtual memory. How are the displayed values calculated?

**Answer:** **RAM utilization** describes how much physical memory is currently in use. The dashboard reads `psutil.virtual_memory()`, which returns:

- `total` — installed physical memory.
- `available` — memory the OS estimates can be given to a new process without swapping.
- `used` — memory currently allocated to processes and the OS.
- `percent` — utilization reported by the OS.

psutil and most operating systems compute the percentage as:

```text
RAM % = (total − available) / total × 100
```

`available` is more meaningful than “totally free” memory because operating systems can reclaim cached pages. This is why the dashboard shows both **used** and **available**.

**Virtual memory** is an abstraction that gives each process its own virtual address space. The memory manager maps virtual pages to physical RAM; pages that do not fit can be moved to a swap area (Linux) or the pagefile (Windows). Virtual memory is therefore not simply “extra RAM” — it is an addressing and paging mechanism backed by RAM and secondary storage.

This project displays **physical RAM** statistics. It does not display swap/pagefile usage, and it does not implement memory allocation or page-replacement algorithms.

---

## Q7. Explain disk utilization and disk I/O. How does the project measure them?

**Answer:** These are two different concepts:

- **Disk utilization (capacity)** — how full a partition is. For each accessible mount point, `psutil.disk_usage(path)` returns `total`, `used`, `free` and `percent`, where `percent = used / total × 100`. The dashboard lists every readable partition and also aggregates total/used/free space.
- **Disk I/O (throughput)** — how quickly data is read from or written to storage. `psutil.disk_io_counters()` returns cumulative `read_bytes` and `write_bytes` since boot. The dashboard keeps the previous sample and computes:

```text
read_speed  = (current read_bytes  − previous read_bytes)  / elapsed seconds
write_speed = (current write_bytes − previous write_bytes) / elapsed seconds
```

The elapsed time is measured with `time.monotonic()`, which is not affected by changes to the system clock. Speeds are shown in bytes per second (formatted as KB/s or MB/s). The first request has no previous sample, so the speed fields are `null`.

Disk I/O counters are system-wide, not per partition. The project never writes to disks and never modifies filesystem contents.

---

## Q8. Explain network I/O and how upload/download speeds are obtained.

**Answer:** **Network I/O** measures data transferred through network interfaces. `psutil.net_io_counters()` provides cumulative counters such as:

- `bytes_recv` — total bytes received since boot.
- `bytes_sent` — total bytes sent since boot.

The dashboard compares consecutive snapshots:

```text
download_speed = (current bytes_recv − previous bytes_recv) / elapsed seconds
upload_speed   = (current bytes_sent − previous bytes_sent) / elapsed seconds
```

It also displays the lifetime totals. If no data moves between samples, the calculated speed is `0 B/s`. On the first request, the speed is `null` because no previous counter exists.

These values measure actual traffic, not the link's maximum bandwidth. They are aggregated across all interfaces and do not show packet loss or per-interface details.

---

## Q9. What are processes and PIDs? How does the dashboard choose the top ten?

**Answer:** A **process** is a running instance of a program. It has its own memory space, resources and execution state. A **PID (Process ID)** is the unique numeric identifier the operating system assigns to a process while it is alive. PIDs can be reused after a process exits.

The dashboard uses `psutil.process_iter()` to scan the process table and reads each process's name, memory percentage and (for the selected ones) CPU percentage. It sorts processes by `memory_percent` in descending order and returns the **top ten**. `memory_percent` is the process's resident memory as a percentage of total physical RAM.

Per-process CPU percentage from psutil represents how much CPU that process used since its previous sample; it can exceed 100% on multi-core systems because one fully used core equals 100% (for example, 250% means about 2.5 cores).

Processes may exit during the scan or deny access. The project catches `NoSuchProcess`, `AccessDenied` and `ZombieProcess`, skips those entries, and continues. It does not terminate, suspend or modify any process.

---

## Q10. How does the application calculate real-time resource usage?

**Answer:** It uses **snapshots and differences**:

| Metric | Source | Calculation |
|---|---|---|
| CPU % | `psutil.cpu_times()` | `(Δtotal − Δidle) / Δtotal × 100` |
| Per-core CPU % | `psutil.cpu_times(percpu=True)` | Same formula for each logical CPU |
| RAM % | `psutil.virtual_memory()` | `(total − available) / total × 100` |
| Disk % | `psutil.disk_usage(path)` | `used / total × 100` |
| Disk read/write speed | `psutil.disk_io_counters()` | `Δbytes / Δseconds` |
| Network download/upload | `psutil.net_io_counters()` | `Δbytes / Δseconds` |
| Process memory % | `psutil.Process.memory_percent()` | Resident memory / total RAM × 100 |
| Process CPU % | `psutil.Process.cpu_percent()` | Process CPU time delta / interval |

Uptime is `current time − psutil.boot_time()`. The server stores the previous CPU, disk and network counters and protects them with a `threading.Lock` so concurrent Flask requests cannot corrupt the calculations. Because rates need two readings, the first response returns `null` for disk and network speeds; the next response, two seconds later, contains real values.

---

## Q11. What is a REST API? Explain the relationship between Flask, the REST API and the frontend.

**Answer:** A **REST API** is a web interface that exposes resources over HTTP using standard methods and representations. This project uses one read-only resource:

```http
GET /api/metrics
Accept: application/json
```

**Flask** is the server-side framework that defines this route. When the route is called, Flask runs `monitor.collect()` and returns JSON with `jsonify()`. The response also sets `Cache-Control: no-store` so browsers do not show a stale snapshot. 404 and 500 errors are returned as JSON too.

The **frontend** is the client. `app.js` calls:

```javascript
const response = await fetch("/api/metrics", { cache: "no-store" });
const data = await response.json();
```

It then updates the page. The frontend and API share the same origin (`http://127.0.0.1:5000`), so no CORS configuration is needed. The API is stateless: every request is independent, and the server does not keep a login session or per-client state. Rendering happens entirely in the browser — Flask does not generate metric HTML.

---

## Q12. How do the charts update every two seconds without reloading the page?

**Answer:** The page is loaded once. JavaScript uses `setTimeout`/`fetch` rather than a full page request:

1. `poll()` calls `loadMetrics()` and waits for the JSON response.
2. The response is rendered into the existing DOM elements.
3. The new CPU and RAM percentages are appended to arrays capped at 60 samples.
4. `drawChart()` clears each `<canvas>` and redraws the grid, area, line and latest point.
5. The next poll is scheduled two seconds after the previous request **started**, so a slow response does not double the interval.

Because only text, styles and canvas pixels change, the browser does not navigate or reload. The loading overlay is shown until the first successful response; if a request fails, an error banner and “Offline” status appear while the last values remain visible, and polling retries automatically.

---

## Q13. How does the project handle inaccessible disks, protected processes and missing metrics?

**Answer:** Each collector is isolated with `try/except`:

- `psutil.disk_partitions()` may list a removable or unmounted volume. If `psutil.disk_usage()` raises `PermissionError`, `OSError` or another error, that partition is skipped and the rest are still displayed.
- `psutil.process_iter()` may encounter protected system processes or processes that exit during iteration. `AccessDenied`, `NoSuchProcess` and `ZombieProcess` are caught; the entry is skipped and the table continues.
- CPU frequency can be unavailable; `psutil.cpu_freq()` is wrapped in `try/except` and the fields stay `null`.
- Disk I/O, network counters, memory statistics and scheduling counters can also be unavailable; they become `null` and the UI displays “—”.
- The first request has no previous disk/network counters, so speeds are `null` by design.
- The UI formats `null` values as “—” and shows an error banner if the whole API request fails.

No exception in a single metric is allowed to crash the API or take the dashboard offline.

---

## Q14. Does this project implement CPU scheduling, memory allocation or process management policies?

**Answer:** **No.** This is an important scope clarification.

The project is a **monitoring dashboard**. It reads counters that the operating system already maintains. It does not decide which process runs next (CPU scheduling), does not allocate or reclaim memory (memory management), and does not terminate, suspend, prioritise or migrate processes.

What it does show is scheduling-related **activity**, such as per-core utilization, context switches, hardware/software interrupts, system calls, the user/system/idle CPU time split and, where the OS provides it, load average. Those are observations of the kernel's behaviour, not implementations of scheduling algorithms.

Similarly, it displays memory usage but does not implement paging, swapping or allocation policies.

---

## Q15. What are the project's limitations, and what could be added in the future?

**Answer:** Current limitations:

- Read-only, local-only, single-user; binds to `127.0.0.1`.
- Samples every two seconds; short spikes can be missed.
- Keeps only 60 samples (about two minutes) in browser memory; no database or history.
- Shows only the top ten processes by memory.
- Disk and network speeds are system-wide aggregates, not per device.
- Windows has no native load average, so that field is labelled unavailable.
- Some metrics (CPU frequency, system calls, software interrupts) are OS-dependent.
- Flask's development server is not intended for production.

Possible future work (not implemented):

- Persist samples to SQLite/CSV and export reports.
- Add configurable intervals and pause/resume.
- Show per-disk and per-interface throughput.
- Add threshold alerts and WebSocket/SSE push updates.
- Add process sorting/filtering and longer chart ranges.
- Provide authentication only if the dashboard is ever exposed beyond loopback.

---

## Quick Formula Reference

```text
CPU %            = (Δtotal_cpu_time − Δidle_time) / Δtotal_cpu_time × 100
RAM %            = (total − available) / total × 100
Disk usage %     = used / total × 100
Disk read speed  = Δread_bytes / Δseconds
Disk write speed = Δwrite_bytes / Δseconds
Download speed   = Δbytes_recv / Δseconds
Upload speed     = Δbytes_sent / Δseconds
Uptime           = current_time − boot_time
```

Where `Δ` means “current cumulative counter minus previous cumulative counter” and elapsed time is measured with `time.monotonic()`.

---

## Key Terms

| Term | Meaning |
|---|---|
| **Utilization** | Percentage of a resource currently in use |
| **Cumulative counter** | A total that only increases, such as bytes received since boot |
| **Rate** | Change in a cumulative counter divided by elapsed time |
| **PID** | Unique identifier assigned to a running process |
| **RSS** | Resident Set Size — physical memory currently used by a process |
| **Virtual memory** | Per-process address space mapped to RAM and swap/pagefile |
| **REST** | HTTP-based interface using resources, standard methods and representations |
| **JSON** | Text format for structured data exchanged between server and browser |
| **Canvas** | HTML element whose pixels are drawn with JavaScript, used here for charts |
| **Loopback** | `127.0.0.1`, the local machine only; not reachable from the network |
