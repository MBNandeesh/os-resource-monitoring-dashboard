/* OS Resource Monitor - dashboard client.
 * Polls /api/metrics every 2 seconds and renders values with vanilla JS.
 */
(function () {
  "use strict";

  const REFRESH_MS = 2000;
  const HISTORY_LIMIT = 60;
  const CPU_COLOR = "#4ade80";
  const RAM_COLOR = "#94a3b8";

  const cpuHistory = [];
  const ramHistory = [];

  const $ = (id) => document.getElementById(id);

  const els = {
    hostname: $("hostname"),
    statusPill: $("status-pill"),
    statusText: $("status-text"),
    lastUpdated: $("last-updated"),
    refreshBtn: $("refresh-btn"),
    loading: $("loading-overlay"),
    errorBanner: $("error-banner"),
    errorMessage: $("error-message"),
    cpuPercent: $("cpu-percent"),
    cpuBar: $("cpu-bar"),
    cpuPhysical: $("cpu-physical"),
    cpuLogical: $("cpu-logical"),
    cpuFrequency: $("cpu-frequency"),
    ramPercent: $("ram-percent"),
    ramBar: $("ram-bar"),
    ramTotal: $("ram-total"),
    ramUsed: $("ram-used"),
    ramAvailable: $("ram-available"),
    diskPercent: $("disk-percent"),
    diskBar: $("disk-bar"),
    diskTotal: $("disk-total"),
    diskUsed: $("disk-used"),
    diskFree: $("disk-free"),
    diskRead: $("disk-read"),
    diskWrite: $("disk-write"),
    netDown: $("net-down"),
    netUp: $("net-up"),
    netRecvTotal: $("net-recv-total"),
    netSentTotal: $("net-sent-total"),
    partitionsBody: $("partitions-body"),
    processBody: $("process-body"),
    sysOs: $("sys-os"),
    sysRelease: $("sys-release"),
    sysPlatform: $("sys-platform"),
    sysHostname: $("sys-hostname"),
    sysArch: $("sys-arch"),
    sysUptime: $("sys-uptime"),
    sysBoot: $("sys-boot"),
    cpuBrand: $("cpu-brand"),
    cpuVendor: $("cpu-vendor"),
    cpuCoreSummary: $("cpu-core-summary"),
    cpuClockRange: $("cpu-clock-range"),
    schedLoad: $("sched-load"),
    schedProcesses: $("sched-processes"),
    schedThreads: $("sched-threads"),
    schedCtx: $("sched-ctx"),
    schedInterrupts: $("sched-interrupts"),
    schedSoftInterrupts: $("sched-soft-interrupts"),
    schedSyscalls: $("sched-syscalls"),
    schedTimes: $("sched-times"),
    coresGrid: $("cores-grid"),
    coresCount: $("cores-count"),
    cpuChart: $("cpu-chart"),
    ramChart: $("ram-chart"),
  };

  let firstLoad = true;
  let pollTimer = null;
  let inFlight = false;

  /* ------------------------------------------------------------ formatting */
  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || isNaN(bytes)) return "—";
    if (bytes === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    const exponent = Math.min(
      Math.floor(Math.log(bytes) / Math.log(1024)),
      units.length - 1
    );
    const value = bytes / Math.pow(1024, exponent);
    const digits = value >= 100 || exponent === 0 ? 0 : value >= 10 ? 1 : 2;
    return value.toFixed(digits) + " " + units[exponent];
  }

  function formatRate(bytesPerSecond) {
    if (bytesPerSecond === null || bytesPerSecond === undefined) return "—";
    return formatBytes(bytesPerSecond) + "/s";
  }

  function formatPercent(value) {
    if (value === null || value === undefined || isNaN(value)) return "—";
    return value.toFixed(1);
  }

  function formatNumber(value) {
    if (value === null || value === undefined) return "—";
    return String(value);
  }

  function formatCount(value) {
    if (value === null || value === undefined || isNaN(value)) return "—";
    return Number(value).toLocaleString();
  }

  function formatFrequency(mhz) {
    if (!mhz) return "—";
    if (mhz >= 1000) return (mhz / 1000).toFixed(2) + " GHz";
    return Math.round(mhz) + " MHz";
  }

  function formatUptime(seconds) {
    if (seconds === null || seconds === undefined) return "—";
    let remaining = Math.max(0, Math.floor(seconds));
    const days = Math.floor(remaining / 86400);
    remaining %= 86400;
    const hours = Math.floor(remaining / 3600);
    remaining %= 3600;
    const minutes = Math.floor(remaining / 60);
    const secs = remaining % 60;
    const parts = [];
    if (days) parts.push(days + "d");
    if (days || hours) parts.push(hours + "h");
    if (days || hours || minutes) parts.push(minutes + "m");
    parts.push(secs + "s");
    return parts.join(" ");
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (isNaN(date.getTime())) return "—";
    return date.toLocaleString();
  }

  function levelFor(percent) {
    if (percent >= 90) return "crit";
    if (percent >= 70) return "warn";
    return "ok";
  }

  function setBar(el, percent) {
    const value = typeof percent === "number" && !isNaN(percent) ? percent : 0;
    el.style.width = Math.max(0, Math.min(100, value)) + "%";
    el.dataset.level = levelFor(value);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function emptyRow(body, columns, message) {
    const row = el("tr", "empty-row");
    const cell = el("td", null, message);
    cell.colSpan = columns;
    row.appendChild(cell);
    body.replaceChildren(row);
  }

  /* ---------------------------------------------------------------- render */
  function renderCpu(cpu) {
    els.cpuPercent.textContent = formatPercent(cpu.percent);
    setBar(els.cpuBar, cpu.percent);
    els.cpuPhysical.textContent = formatNumber(cpu.physical_cores);
    els.cpuLogical.textContent = formatNumber(cpu.logical_cores);
    els.cpuFrequency.textContent = formatFrequency(cpu.frequency_mhz);
  }

  function renderMemory(memory) {
    els.ramPercent.textContent = formatPercent(memory.percent);
    setBar(els.ramBar, memory.percent);
    els.ramTotal.textContent = formatBytes(memory.total);
    els.ramUsed.textContent = formatBytes(memory.used);
    els.ramAvailable.textContent = formatBytes(memory.available);
  }

  function renderDisk(disk) {
    els.diskPercent.textContent = formatPercent(disk.percent);
    setBar(els.diskBar, disk.percent);
    els.diskTotal.textContent = formatBytes(disk.total);
    els.diskUsed.textContent = formatBytes(disk.used);
    els.diskFree.textContent = formatBytes(disk.free);
    els.diskRead.textContent = formatRate(disk.read_speed);
    els.diskWrite.textContent = formatRate(disk.write_speed);
  }

  function renderNetwork(network) {
    els.netDown.textContent = formatRate(network.download_speed);
    els.netUp.textContent = formatRate(network.upload_speed);
    els.netRecvTotal.textContent = formatBytes(network.bytes_recv);
    els.netSentTotal.textContent = formatBytes(network.bytes_sent);
  }

  function renderPartitions(partitions) {
    if (!Array.isArray(partitions) || partitions.length === 0) {
      emptyRow(els.partitionsBody, 7, "No accessible disk partitions were found.");
      return;
    }
    const fragment = document.createDocumentFragment();
    partitions.forEach(function (part) {
      const row = document.createElement("tr");
      row.appendChild(el("td", "mono", part.device || "—"));
      row.appendChild(el("td", "mono", part.mountpoint || "—"));
      row.appendChild(el("td", null, part.fstype || "—"));
      row.appendChild(el("td", null, formatBytes(part.total)));
      row.appendChild(el("td", null, formatBytes(part.used)));
      row.appendChild(el("td", null, formatBytes(part.free)));

      const cell = document.createElement("td");
      const wrap = el("div", "usage-cell");
      const bar = el("div", "mini-bar");
      const fill = document.createElement("span");
      const percent = typeof part.percent === "number" ? part.percent : 0;
      fill.style.width = Math.max(0, Math.min(100, percent)) + "%";
      fill.dataset.level = levelFor(percent);
      bar.appendChild(fill);
      wrap.appendChild(bar);
      wrap.appendChild(el("span", "usage-text", formatPercent(part.percent) + "%"));
      cell.appendChild(wrap);
      row.appendChild(cell);

      fragment.appendChild(row);
    });
    els.partitionsBody.replaceChildren(fragment);
  }

  function renderProcesses(processes) {
    if (!Array.isArray(processes) || processes.length === 0) {
      emptyRow(els.processBody, 5, "No readable processes were found.");
      return;
    }
    const fragment = document.createDocumentFragment();
    processes.forEach(function (proc, index) {
      const row = document.createElement("tr");
      row.appendChild(el("td", "mono", index + 1));

      const nameCell = el("td", "name-cell", proc.name || "unknown");
      nameCell.title = proc.name || "unknown";
      row.appendChild(nameCell);

      row.appendChild(el("td", "mono", formatNumber(proc.pid)));
      row.appendChild(el("td", null, formatPercent(proc.cpu_percent) + "%"));
      row.appendChild(el("td", null, formatPercent(proc.memory_percent) + "%"));
      fragment.appendChild(row);
    });
    els.processBody.replaceChildren(fragment);
  }

  function renderSystem(system) {
    const osLabel = [system.os_name, system.os_release].filter(Boolean).join(" ");
    els.sysOs.textContent = osLabel || "—";
    els.sysRelease.textContent = system.os_version || "—";
    els.sysPlatform.textContent = system.platform || "—";
    els.sysHostname.textContent = system.hostname || "—";
    els.sysUptime.textContent = formatUptime(system.uptime_seconds);
    els.sysBoot.textContent = formatDate(system.boot_time);
  }

  function renderProcessor(cpu, system) {
    els.cpuBrand.textContent = cpu.brand || "Processor name not exposed by this OS.";
    els.cpuVendor.textContent = cpu.vendor || "CPU";

    const architecture = system.architecture_label || system.architecture || "—";
    els.sysArch.textContent = system.architecture
      ? architecture + " · " + system.architecture
      : architecture;

    els.cpuCoreSummary.textContent =
      formatNumber(cpu.physical_cores) + " / " + formatNumber(cpu.logical_cores);

    const current = formatFrequency(cpu.frequency_mhz);
    const max = cpu.frequency_max_mhz
      ? formatFrequency(cpu.frequency_max_mhz)
      : null;
    els.cpuClockRange.textContent = max ? current + " / " + max : current;
  }

  function renderScheduling(scheduling, cpu) {
    const loads = scheduling.load_avg;
    if (scheduling.load_supported === false) {
      els.schedLoad.textContent = "Not provided by this OS";
    } else {
      els.schedLoad.textContent =
        Array.isArray(loads) && loads.length === 3
          ? loads
              .map(function (value) {
                return value.toFixed(2);
              })
              .join(" / ")
          : "—";
    }

    els.schedProcesses.textContent = formatCount(scheduling.process_count);
    els.schedThreads.textContent = formatCount(scheduling.thread_count);
    els.schedCtx.textContent = formatCount(scheduling.context_switches);
    els.schedInterrupts.textContent = formatCount(scheduling.interrupts);
    els.schedSoftInterrupts.textContent = formatCount(scheduling.soft_interrupts);
    els.schedSyscalls.textContent = scheduling.syscalls
      ? formatCount(scheduling.syscalls)
      : "Not exposed by this OS";

    const times = cpu.times_percent;
    els.schedTimes.textContent = times
      ? formatPercent(times.user) +
        "% / " +
        formatPercent(times.system) +
        "% / " +
        formatPercent(times.idle) +
        "%"
      : "—";
  }

  function renderCores(cpu) {
    const cores = cpu.per_core;
    if (!Array.isArray(cores) || cores.length === 0) {
      els.coresCount.textContent = "";
      els.coresGrid.replaceChildren(
        el("span", "hint", "Per-core usage is not available on this system.")
      );
      return;
    }

    els.coresCount.textContent = cores.length + " logical processors";
    const fragment = document.createDocumentFragment();
    cores.forEach(function (value, index) {
      const percent = typeof value === "number" ? value : 0;

      const item = el("div", "core-item");
      const head = el("div", "core-head");
      head.appendChild(el("span", null, "Core " + index));
      head.appendChild(el("span", "core-value", formatPercent(percent) + "%"));
      item.appendChild(head);

      const bar = el("div", "mini-bar");
      const fill = document.createElement("span");
      fill.style.width = Math.max(0, Math.min(100, percent)) + "%";
      fill.dataset.level = levelFor(percent);
      bar.appendChild(fill);
      item.appendChild(bar);

      fragment.appendChild(item);
    });
    els.coresGrid.replaceChildren(fragment);
  }

  /* ----------------------------------------------------------------- charts */
  function prepareCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 10);
    const height = Math.max(rect.height, 10);
    const dpr = window.devicePixelRatio || 1;

    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx: ctx, width: width, height: height };
  }

  function drawChart(canvas, values, color) {
    const prepared = prepareCanvas(canvas);
    const ctx = prepared.ctx;
    const width = prepared.width;
    const height = prepared.height;
    const padding = { top: 12, right: 8, bottom: 20, left: 34 };
    const plotWidth = Math.max(1, width - padding.left - padding.right);
    const plotHeight = Math.max(1, height - padding.top - padding.bottom);

    ctx.font = "11px 'Segoe UI', system-ui, sans-serif";
    ctx.textBaseline = "middle";

    // Horizontal grid lines at 0/25/50/75/100 %.
    for (let i = 0; i <= 4; i += 1) {
      const value = 100 - i * 25;
      const y = padding.top + (i / 4) * plotHeight;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = "rgba(147, 163, 184, 0.75)";
      ctx.textAlign = "right";
      ctx.fillText(value + "%", padding.left - 8, y);
    }

    if (values.length === 0) {
      ctx.fillStyle = "rgba(147, 163, 184, 0.7)";
      ctx.textAlign = "center";
      ctx.fillText("Collecting samples…", padding.left + plotWidth / 2, padding.top + plotHeight / 2);
      return;
    }

    const step = plotWidth / Math.max(1, HISTORY_LIMIT - 1);
    const points = values.map(function (value, index) {
      const clamped = Math.max(0, Math.min(100, value || 0));
      return {
        x: padding.left + index * step,
        y: padding.top + plotHeight - (clamped / 100) * plotHeight,
      };
    });

    // Area fill under the line.
    const gradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + plotHeight);
    gradient.addColorStop(0, hexToRgba(color, 0.32));
    gradient.addColorStop(1, hexToRgba(color, 0.02));
    ctx.beginPath();
    ctx.moveTo(points[0].x, padding.top + plotHeight);
    points.forEach(function (point) {
      ctx.lineTo(point.x, point.y);
    });
    ctx.lineTo(points[points.length - 1].x, padding.top + plotHeight);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Line.
    ctx.beginPath();
    points.forEach(function (point, index) {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // Highlight the newest sample.
    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(last.x, last.y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(color, 0.2);
    ctx.fill();
  }

  function hexToRgba(hex, alpha) {
    const value = hex.replace("#", "");
    const r = parseInt(value.substring(0, 2), 16);
    const g = parseInt(value.substring(2, 4), 16);
    const b = parseInt(value.substring(4, 6), 16);
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  /* ----------------------------------------------------------------- states */
  function setStatus(state, message) {
    els.statusPill.dataset.state = state;
    els.statusText.textContent = message;
  }

  function hideLoading() {
    if (firstLoad) {
      firstLoad = false;
      els.loading.hidden = true;
    }
  }

  function showError(message) {
    els.errorBanner.hidden = false;
    els.errorMessage.textContent = message;
    setStatus("error", "Offline");
  }

  function clearError() {
    els.errorBanner.hidden = true;
    setStatus("live", "Live");
  }

  /* ------------------------------------------------------------------- data */
  function render(data) {
    const cpu = data.cpu || {};
    const memory = data.memory || {};
    const system = data.system || {};

    renderCpu(cpu);
    renderMemory(memory);
    renderDisk(data.disk || {});
    renderNetwork(data.network || {});
    renderPartitions(data.partitions);
    renderProcesses(data.processes);
    renderSystem(system);
    renderProcessor(cpu, system);
    renderScheduling(data.scheduling || {}, cpu);
    renderCores(cpu);

    if (system.hostname) {
      els.hostname.textContent = system.hostname;
    }

    if (typeof cpu.percent === "number") {
      cpuHistory.push(cpu.percent);
      if (cpuHistory.length > HISTORY_LIMIT) cpuHistory.shift();
    }
    if (typeof memory.percent === "number") {
      ramHistory.push(memory.percent);
      if (ramHistory.length > HISTORY_LIMIT) ramHistory.shift();
    }
    drawChart(els.cpuChart, cpuHistory, CPU_COLOR);
    drawChart(els.ramChart, ramHistory, RAM_COLOR);

    const stamp = data.timestamp ? new Date(data.timestamp) : new Date();
    els.lastUpdated.textContent = "Updated " + stamp.toLocaleTimeString();
    clearError();
    hideLoading();
  }

  async function loadMetrics() {
    if (inFlight) return;
    inFlight = true;
    try {
      const response = await fetch("/api/metrics", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error("The server returned HTTP " + response.status + ".");
      }
      const data = await response.json();
      render(data);
    } catch (error) {
      const detail = error && error.message ? error.message : "Unknown error";
      const message = detail.endsWith(".") ? detail : detail + ".";
      showError(message + " Retrying in 2 seconds…");
      if (firstLoad) {
        hideLoading();
        els.lastUpdated.textContent = "No data yet";
      }
    } finally {
      inFlight = false;
    }
  }

  // Count the refresh interval from when the request started, not from when
  // it finished, so a slower response does not delay the next sample.
  function scheduleNext(elapsed) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, Math.max(0, REFRESH_MS - elapsed));
  }

  async function poll() {
    const started = Date.now();
    await loadMetrics();
    scheduleNext(Date.now() - started);
  }

  els.refreshBtn.addEventListener("click", function () {
    els.refreshBtn.disabled = true;
    poll().finally(function () {
      els.refreshBtn.disabled = false;
    });
  });

  let resizeTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      drawChart(els.cpuChart, cpuHistory, CPU_COLOR);
      drawChart(els.ramChart, ramHistory, RAM_COLOR);
    }, 120);
  });

  poll();
})();
