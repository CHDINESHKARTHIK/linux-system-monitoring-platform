import time
import psutil


def collect_metrics():
    # Get CPU utilization
    cpu_usage = psutil.cpu_percent(interval=1)

    # Get RAM information
    memory = psutil.virtual_memory()

    # Get disk usage for the Linux root filesystem
    disk = psutil.disk_usage('/')

    # Get network I/O statistics per network interface
    net_stats = psutil.net_io_counters(pernic=True)
    network_counters = {}
    for interface, stats in net_stats.items():
        network_counters[interface] = {
            "bytes_sent_mib": round(stats.bytes_sent / (1024 ** 2), 2),
            "bytes_recv_mib": round(stats.bytes_recv / (1024 ** 2), 2),
            "packets_sent": stats.packets_sent,
            "packets_recv": stats.packets_recv,
        }

    # Measure network speed over a 1-second interval
    net_before = psutil.net_io_counters(pernic=True)
    time.sleep(1)
    net_after = psutil.net_io_counters(pernic=True)

    network_speeds = {}
    for interface, before_stats in net_before.items():
        if interface not in net_after:
            continue
        after_stats = net_after[interface]
        download_speed = (after_stats.bytes_recv - before_stats.bytes_recv) / (1024 ** 2)
        upload_speed = (after_stats.bytes_sent - before_stats.bytes_sent) / (1024 ** 2)
        network_speeds[interface] = {
            "download_mib_s": round(download_speed, 2),
            "upload_mib_s": round(upload_speed, 2),
        }

    # Get running processes (RAM usage and initialize CPU measurement)
    sampled_processes = []
    for proc in psutil.process_iter():
        try:
            pid = proc.pid
            name = proc.name()
            rss_mib = proc.memory_info().rss / (1024 ** 2)
            proc.cpu_percent(interval=None)
            sampled_processes.append((proc, pid, name, rss_mib))
        except (psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess):
            continue

    # Start CPU sampling timer immediately after all process CPU counters are initialized
    cpu_sample_start = time.monotonic()

    sampled_processes.sort(key=lambda item: item[3], reverse=True)
    top_ram_processes = [
        {"pid": pid, "name": name, "rss_mib": round(rss_mib, 2)}
        for _, pid, name, rss_mib in sampled_processes[:10]
    ]

    # Wait approximately one second before collecting second CPU readings
    elapsed = time.monotonic() - cpu_sample_start
    if elapsed < 1.0:
        time.sleep(1.0 - elapsed)

    # Collect CPU utilization for each previously scanned process
    cpu_processes = []
    for proc, pid, name, _ in sampled_processes:
        try:
            cpu_pct = proc.cpu_percent(interval=None)
            cpu_processes.append((pid, name, cpu_pct))
        except (psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess):
            continue

    cpu_processes.sort(key=lambda item: item[2], reverse=True)
    top_cpu_processes = [
        {"pid": pid, "name": name, "cpu_percent": round(cpu_pct, 2)}
        for pid, name, cpu_pct in cpu_processes[:10]
    ]

    return {
        "cpu_usage_percent": cpu_usage,
        "ram": {
            "total_gb": round(memory.total / (1024 ** 3), 2),
            "used_gb": round(memory.used / (1024 ** 3), 2),
            "usage_percent": memory.percent,
        },
        "disk": {
            "path": "/",
            "total_gb": round(disk.total / (1024 ** 3), 2),
            "used_gb": round(disk.used / (1024 ** 3), 2),
            "free_gb": round(disk.free / (1024 ** 3), 2),
            "usage_percent": disk.percent,
        },
        "network": {
            "counters": network_counters,
            "speeds": network_speeds,
        },
        "top_processes_by_ram": top_ram_processes,
        "top_processes_by_cpu": top_cpu_processes,
    }


def display_metrics(metrics):
    print("===== SYSTEM MONITORING =====")
    print(f"CPU Usage: {metrics['cpu_usage_percent']}%")
    print(f"Total RAM: {metrics['ram']['total_gb']:.2f} GB")
    print(f"Used RAM: {metrics['ram']['used_gb']:.2f} GB")
    print(f"RAM Usage: {metrics['ram']['usage_percent']}%")
    print(f"Total Disk: {metrics['disk']['total_gb']:.2f} GB")
    print(f"Used Disk: {metrics['disk']['used_gb']:.2f} GB")
    print(f"Free Disk: {metrics['disk']['free_gb']:.2f} GB")
    print(f"Disk Usage: {metrics['disk']['usage_percent']}%")

    for interface, stats in metrics["network"]["counters"].items():
        print(f"Interface: {interface}")
        print(f"  Bytes Sent: {stats['bytes_sent_mib']:.2f} MiB")
        print(f"  Bytes Received: {stats['bytes_recv_mib']:.2f} MiB")
        print(f"  Packets Sent: {stats['packets_sent']}")
        print(f"  Packets Received: {stats['packets_recv']}")

    for interface, speeds in metrics["network"]["speeds"].items():
        print(f"Interface Speed ({interface}):")
        print(f"  Download Speed: {speeds['download_mib_s']:.2f} MiB/s")
        print(f"  Upload Speed: {speeds['upload_mib_s']:.2f} MiB/s")

    print("Top 10 Processes by RAM Usage:")
    for proc in metrics["top_processes_by_ram"]:
        print(f"  PID: {proc['pid']} | Name: {proc['name']} | RSS: {proc['rss_mib']:.2f} MiB")

    print("Top 10 Processes by CPU Usage:")
    for proc in metrics["top_processes_by_cpu"]:
        print(f"  PID: {proc['pid']} | Name: {proc['name']} | CPU: {proc['cpu_percent']:.2f}%")


if __name__ == "__main__":
    data = collect_metrics()
    display_metrics(data)
