"""Collect real system metrics for the OS Resource Monitoring Dashboard.

Every value returned by this module comes from psutil or the platform module,
i.e. from the machine that runs the Flask application. Rates are derived from
consecutive readings of cumulative counters.
"""

from __future__ import annotations

import platform
import socket
import threading
import time
from datetime import datetime, timezone

import psutil

def _safe_int(value):
    """Return an int for a counter that may be missing, else None."""
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _rate(current, previous, elapsed):
    """Convert the delta of two cumulative counters into units per second."""
    if current is None or previous is None or elapsed <= 0:
        return None
    return max(0.0, (current - previous) / elapsed)


def _round(value, digits=1):
    return None if value is None else round(value, digits)


def _cpu_brand():
    """Return the marketing name of the CPU, e.g. '13th Gen Intel(R) Core(TM) i5-13400'."""
    system = platform.system()
    try:
        if system == "Windows":
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
            ) as key:
                value, _ = winreg.QueryValueEx(key, "ProcessorNameString")
            if value:
                return " ".join(str(value).split())
        elif system == "Linux":
            with open("/proc/cpuinfo", encoding="utf-8", errors="ignore") as handle:
                for line in handle:
                    if line.lower().startswith("model name"):
                        return line.split(":", 1)[1].strip()
        elif system == "Darwin":
            import subprocess

            result = subprocess.run(
                ["sysctl", "-n", "machdep.cpu.brand_string"],
                capture_output=True,
                text=True,
                timeout=2,
            )
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
    except Exception:
        # The CPU name is optional information; fall through to platform.processor().
        pass

    processor = platform.processor()
    return processor.strip() or None


def _cpu_vendor(*labels):
    """Infer the CPU vendor from the CPU name / processor string."""
    text = " ".join(str(label) for label in labels if label).lower()
    for needle, vendor in (
        ("intel", "Intel"),
        ("amd", "AMD"),
        ("apple", "Apple"),
        ("qualcomm", "Qualcomm"),
        ("arm", "ARM"),
    ):
        if needle in text:
            return vendor
    return None


def _times_percent(previous, current):
    """Busy percentage between two cumulative cpu_times() snapshots."""
    prev = previous._asdict()
    curr = current._asdict()
    total_delta = sum(curr.values()) - sum(prev.values())
    if total_delta <= 0:
        return None
    idle_delta = curr.get("idle", 0) - prev.get("idle", 0)
    busy_delta = min(total_delta, max(0, total_delta - idle_delta))
    return busy_delta / total_delta * 100


def _times_breakdown(previous, current):
    """User / system / idle share of CPU time between two snapshots."""
    prev = previous._asdict()
    curr = current._asdict()
    total_delta = sum(curr.values()) - sum(prev.values())
    if total_delta <= 0:
        return None

    def share(field):
        if field not in curr:
            return None
        return _round(max(0.0, (curr[field] - prev[field]) / total_delta * 100))

    return {
        "user": share("user"),
        "system": share("system"),
        "idle": share("idle"),
        "iowait": share("iowait"),
    }


def _architecture_label(machine):
    """Turn a platform.machine() value into a human readable architecture."""
    key = (machine or "").lower()
    if key in {"amd64", "x86_64", "x64"}:
        return "x86-64 (64-bit)"
    if key in {"x86", "i386", "i686"}:
        return "x86 (32-bit)"
    if key in {"arm64", "aarch64"}:
        return "ARM64 (64-bit)"
    if key.startswith("arm"):
        return "ARM (32-bit)"
    return machine or None


class SystemMonitor:
    """Thread-safe collector that remembers the previous counter sample."""

    def __init__(self):
        self._lock = threading.Lock()
        self._prev_net = None
        self._prev_net_time = None
        self._prev_disk_io = None
        self._prev_disk_io_time = None
        self._brand = _cpu_brand()
        self._vendor = _cpu_vendor(self._brand, platform.processor())
        # CPU percentages are derived from our own cumulative-time snapshots.
        # psutil.cpu_percent() keeps its baseline per thread, which is unreliable
        # when Flask serves requests from different worker threads.
        self._prev_cpu = None
        self._prev_percpu = []
        self._prev_cpu_time = None
        self._last_percent = None
        self._last_per_core = []
        self._last_times = None
        self._thread_count = None
        self._thread_count_time = 0.0
        try:
            self._prev_cpu = psutil.cpu_times()
            self._prev_percpu = psutil.cpu_times(percpu=True)
            self._prev_cpu_time = time.monotonic()
        except Exception:  # pragma: no cover - extremely defensive
            pass
        # Prime per-process CPU counters so the first process table is accurate.
        try:
            for _proc in psutil.process_iter(["cpu_percent"]):
                pass
        except Exception:  # pragma: no cover - extremely defensive
            pass

    # ------------------------------------------------------------------ CPU
    def _cpu_usage(self):
        """Overall/per-core utilization from cumulative CPU time counters."""
        try:
            total = psutil.cpu_times()
            per_cpu = psutil.cpu_times(percpu=True)
        except Exception:
            return self._last_percent, self._last_per_core, self._last_times

        now = time.monotonic()
        percent = None
        per_core = []
        times_percent = None
        elapsed = now - self._prev_cpu_time if self._prev_cpu_time else 0.0

        if self._prev_cpu is not None and elapsed >= 0.1:
            percent = _times_percent(self._prev_cpu, total)
            for before, after in zip(self._prev_percpu, per_cpu):
                value = _times_percent(before, after)
                per_core.append(_round(value) if value is not None else 0.0)
            times_percent = _times_breakdown(self._prev_cpu, total)

        self._prev_cpu = total
        self._prev_percpu = per_cpu
        self._prev_cpu_time = now

        if percent is None:
            # Too soon after the previous snapshot (or counters unavailable).
            return self._last_percent, self._last_per_core, self._last_times

        percent = _round(percent)
        self._last_percent = percent
        self._last_per_core = per_core
        self._last_times = times_percent
        return percent, per_core, times_percent

    def _cpu(self):
        percent, per_core, times_percent = self._cpu_usage()
        data = {
            "percent": percent,
            "physical_cores": None,
            "logical_cores": None,
            "frequency_mhz": None,
            "frequency_min_mhz": None,
            "frequency_max_mhz": None,
            "brand": self._brand,
            "vendor": self._vendor,
            "per_core": per_core,
            "times_percent": times_percent,
        }
        try:
            data["physical_cores"] = psutil.cpu_count(logical=False)
        except Exception:
            pass
        try:
            data["logical_cores"] = psutil.cpu_count(logical=True)
        except Exception:
            pass
        try:
            freq = psutil.cpu_freq()
            if freq is not None:
                data["frequency_mhz"] = _round(freq.current, 0)
                data["frequency_min_mhz"] = _round(freq.min, 0)
                data["frequency_max_mhz"] = _round(freq.max, 0)
        except Exception:
            # Frequency is not exposed on every platform (or driver).
            pass
        return data

    # ------------------------------------------------------------------ RAM
    def _memory(self):
        data = {"total": None, "used": None, "available": None, "percent": None}
        try:
            mem = psutil.virtual_memory()
            data.update(
                total=_safe_int(mem.total),
                used=_safe_int(mem.used),
                available=_safe_int(mem.available),
                percent=_round(mem.percent),
            )
        except Exception:
            pass
        return data

    # ----------------------------------------------------------------- Disk
    def _partitions(self):
        """List accessible disk partitions with usage information."""
        partitions = []
        try:
            raw_partitions = psutil.disk_partitions(all=False)
        except Exception:
            return partitions

        seen = set()
        for part in raw_partitions:
            key = (part.device, part.mountpoint)
            if key in seen:
                continue
            seen.add(key)
            try:
                usage = psutil.disk_usage(part.mountpoint)
            except Exception:
                # Removable / unmounted / inaccessible volumes are skipped.
                continue
            partitions.append(
                {
                    "device": part.device,
                    "mountpoint": part.mountpoint,
                    "fstype": part.fstype,
                    "total": _safe_int(usage.total),
                    "used": _safe_int(usage.used),
                    "free": _safe_int(usage.free),
                    "percent": _round(usage.percent),
                }
            )
        return partitions

    def _disk(self, partitions):
        total = sum(p["total"] for p in partitions if p["total"])
        used = sum(p["used"] for p in partitions if p["used"])
        free = sum(p["free"] for p in partitions if p["free"])
        percent = _round(used / total * 100) if total else None

        read_speed = write_speed = None
        read_bytes = write_bytes = None
        try:
            counters = psutil.disk_io_counters()
        except Exception:
            counters = None

        now = time.monotonic()
        if counters is not None:
            read_bytes = _safe_int(counters.read_bytes)
            write_bytes = _safe_int(counters.write_bytes)
            if self._prev_disk_io is not None and self._prev_disk_io_time is not None:
                elapsed = now - self._prev_disk_io_time
                read_speed = _rate(read_bytes, self._prev_disk_io[0], elapsed)
                write_speed = _rate(write_bytes, self._prev_disk_io[1], elapsed)
            self._prev_disk_io = (read_bytes, write_bytes)
            self._prev_disk_io_time = now

        return {
            "total": total or None,
            "used": used or None,
            "free": free or None,
            "percent": percent,
            "read_speed": _round(read_speed, 0),
            "write_speed": _round(write_speed, 0),
            "read_bytes": read_bytes,
            "write_bytes": write_bytes,
        }

    # -------------------------------------------------------------- Network
    def _network(self):
        data = {
            "download_speed": None,
            "upload_speed": None,
            "bytes_recv": None,
            "bytes_sent": None,
        }
        try:
            counters = psutil.net_io_counters()
        except Exception:
            counters = None

        now = time.monotonic()
        if counters is not None:
            bytes_recv = _safe_int(counters.bytes_recv)
            bytes_sent = _safe_int(counters.bytes_sent)
            data["bytes_recv"] = bytes_recv
            data["bytes_sent"] = bytes_sent
            if self._prev_net is not None and self._prev_net_time is not None:
                elapsed = now - self._prev_net_time
                data["download_speed"] = _round(
                    _rate(bytes_recv, self._prev_net[0], elapsed), 0
                )
                data["upload_speed"] = _round(
                    _rate(bytes_sent, self._prev_net[1], elapsed), 0
                )
            self._prev_net = (bytes_recv, bytes_sent)
            self._prev_net_time = now
        return data

    # ------------------------------------------------------------- Processes
    def _processes(self, limit=10):
        """Return the top processes by memory plus process/thread totals.

        CPU percentages are only queried for the top 10, and the system-wide
        thread count is cached for 30 seconds: on Windows each per-process
        query opens a handle, so scanning all processes for every field is
        needlessly slow.
        """
        rows = []
        thread_count = 0
        cached_threads = getattr(self, "_thread_count", None)
        threads_due = cached_threads is None or (
            time.monotonic() - getattr(self, "_thread_count_time", 0.0) >= 30.0
        )
        attrs = ["pid", "name", "memory_percent"]
        if threads_due:
            attrs.append("num_threads")

        try:
            iterator = psutil.process_iter(attrs)
        except Exception:
            return rows, None, cached_threads

        for proc in iterator:
            try:
                info = proc.info
                if not info or info.get("pid") is None:
                    continue
                if threads_due:
                    thread_count += info.get("num_threads") or 0
                rows.append(
                    {
                        "pid": info["pid"],
                        "name": info.get("name") or "unknown",
                        "memory_percent": _round(info.get("memory_percent") or 0.0),
                        "_proc": proc,
                    }
                )
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                # The process disappeared or is not readable: skip it.
                continue
            except Exception:
                continue

        rows.sort(key=lambda item: item["memory_percent"] or 0.0, reverse=True)
        top = []
        for row in rows[:limit]:
            proc = row.pop("_proc", None)
            cpu_percent = 0.0
            if proc is not None:
                try:
                    cpu_percent = proc.cpu_percent(interval=None) or 0.0
                except Exception:
                    cpu_percent = 0.0
            top.append(
                {
                    "pid": row["pid"],
                    "name": row["name"],
                    "cpu_percent": _round(cpu_percent),
                    "memory_percent": row["memory_percent"],
                }
            )

        try:
            process_count = len(psutil.pids())
        except Exception:
            process_count = len(rows)

        if threads_due:
            self._thread_count = thread_count
            self._thread_count_time = time.monotonic()
        return top, process_count, getattr(self, "_thread_count", None)

    # ----------------------------------------------------------- Scheduling
    def _scheduling(self, process_count, thread_count):
        """Kernel scheduling activity: load, context switches, interrupts."""
        # Windows has no native load average; psutil only emulates it and it
        # reports zeros even under load, so do not present it as real data.
        load_supported = platform.system() != "Windows"
        data = {
            "load_avg": None,
            "load_supported": load_supported,
            "process_count": process_count,
            "thread_count": thread_count,
            "context_switches": None,
            "interrupts": None,
            "soft_interrupts": None,
            "syscalls": None,
        }
        if load_supported:
            try:
                data["load_avg"] = [round(value, 2) for value in psutil.getloadavg()]
            except Exception:
                pass
        try:
            stats = psutil.cpu_stats()
            data["context_switches"] = _safe_int(getattr(stats, "ctx_switches", None))
            data["interrupts"] = _safe_int(getattr(stats, "interrupts", None))
            # Windows reports 0 for counters it does not expose.
            soft = _safe_int(getattr(stats, "soft_interrupts", None))
            data["soft_interrupts"] = soft or None
            syscalls = _safe_int(getattr(stats, "syscalls", None))
            data["syscalls"] = syscalls or None
        except Exception:
            pass
        return data

    # ---------------------------------------------------------- System info
    def _system(self):
        boot_time = None
        uptime = None
        try:
            boot_time = psutil.boot_time()
            uptime = max(0, int(time.time() - boot_time))
        except Exception:
            pass

        machine = platform.machine() or None
        return {
            "os_name": platform.system() or None,
            "os_release": platform.release() or None,
            "os_version": platform.version() or None,
            "platform": platform.platform() or None,
            "hostname": socket.gethostname(),
            "architecture": machine,
            "architecture_label": _architecture_label(machine),
            "uptime_seconds": uptime,
            "boot_time": (
                datetime.fromtimestamp(boot_time, tz=timezone.utc).isoformat()
                if boot_time
                else None
            ),
        }

    # --------------------------------------------------------------- Public
    def collect(self):
        """Return one complete metrics snapshot as a JSON-serialisable dict."""
        with self._lock:
            cpu = self._cpu()
            memory = self._memory()
            partitions = self._partitions()
            disk = self._disk(partitions)
            network = self._network()
            processes, process_count, thread_count = self._processes()
            scheduling = self._scheduling(process_count, thread_count)
            system = self._system()

        return {
            "timestamp": int(time.time() * 1000),
            "cpu": cpu,
            "memory": memory,
            "disk": disk,
            "partitions": partitions,
            "network": network,
            "scheduling": scheduling,
            "processes": processes,
            "system": system,
        }
