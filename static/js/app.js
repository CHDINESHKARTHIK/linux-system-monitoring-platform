(function (global) {
    "use strict";

    // Configurable initial health thresholds (%)
    const HEALTH_THRESHOLDS = {
        cpu: { warning: 70, critical: 90 },
        ram: { warning: 75, critical: 90 },
        disk: { warning: 80, critical: 90 },
    };

    const AUTO_REFRESH_MS = 30000;

    const VIEW_TITLES = {
        overview: "System Overview",
        cpu: "CPU Monitoring",
        ram: "Memory Monitoring",
        disk: "Storage Monitoring",
        network: "Network Monitoring",
        processes: "Process Monitoring",
    };

    const state = {
        activeView: "overview",
        activeRange: "1h",
        isRefreshing: false,
        autoRefreshTimerId: null,
    };

    function isValidNumber(value) {
        return typeof value === "number" && Number.isFinite(value);
    }

    function getMetricStatus(metricKey, value) {
        if (!isValidNumber(value)) {
            return "unavailable";
        }
        const limits = HEALTH_THRESHOLDS[metricKey];
        if (value >= limits.critical) {
            return "critical";
        }
        if (value >= limits.warning) {
            return "warning";
        }
        return "healthy";
    }

    function computeOverallHealth(cpuPct, ramPct, diskPct) {
        const statuses = [
            getMetricStatus("cpu", cpuPct),
            getMetricStatus("ram", ramPct),
            getMetricStatus("disk", diskPct),
        ];

        // Missing resource data must result in an unavailable status, never Healthy
        if (statuses.includes("unavailable")) {
            return "unavailable";
        }
        if (statuses.includes("critical")) {
            return "critical";
        }
        if (statuses.includes("warning")) {
            return "warning";
        }
        return "healthy";
    }

    function formatStatusLabel(statusKey) {
        if (statusKey === "healthy") return "Healthy";
        if (statusKey === "warning") return "Warning";
        if (statusKey === "critical") return "Critical";
        return "Unavailable";
    }

    function setBadge(elementId, statusKey, customLabel) {
        const el = document.getElementById(elementId);
        if (!el) {
            return;
        }
        el.className = "badge badge-" + statusKey;
        el.textContent = customLabel || formatStatusLabel(statusKey);
    }

    function setApiStatus(isOnline, detailText) {
        const pill = document.getElementById("apiStatusPill");
        const text = document.getElementById("apiStatusText");
        if (!pill || !text) {
            return;
        }
        pill.className = "status-pill " + (isOnline ? "status-healthy" : "status-critical");
        text.textContent = detailText;
    }

    function setSystemHealth(statusKey) {
        const pill = document.getElementById("systemHealthPill");
        const text = document.getElementById("systemHealthText");
        if (pill && text) {
            pill.className = "status-pill status-" + statusKey;
            text.textContent = "System: " + formatStatusLabel(statusKey);
        }
        setBadge("cardHealthBadge", statusKey);
    }

    function setErrorBanner(message) {
        const banner = document.getElementById("errorBanner");
        const text = document.getElementById("errorBannerText");
        if (!banner || !text) {
            return;
        }
        if (message) {
            text.textContent = message;
            banner.hidden = false;
        } else {
            banner.hidden = true;
            text.textContent = "";
        }
    }

    function setLoadingState(isLoading) {
        const loadingBanner = document.getElementById("loadingBanner");
        const refreshBtn = document.getElementById("manualRefreshBtn");
        const spinner = document.getElementById("refreshSpinner");
        const btnText = document.getElementById("refreshBtnText");

        if (loadingBanner) loadingBanner.hidden = !isLoading;
        if (refreshBtn) refreshBtn.disabled = isLoading;
        if (spinner) spinner.hidden = !isLoading;
        if (btnText) btnText.textContent = isLoading ? "Refreshing..." : "Refresh";
    }

    function renderUnavailableMetrics() {
        document.getElementById("cpuValue").textContent = "--";
        document.getElementById("ramValue").textContent = "--";
        document.getElementById("ramDetail").textContent = "-- / -- GB";
        document.getElementById("diskValue").textContent = "--";
        document.getElementById("diskDetail").textContent = "-- / -- GB";
        document.getElementById("networkValue").textContent = "--";
        document.getElementById("networkDetail").textContent = "Active interfaces: --";
        document.getElementById("hostValue").textContent = "--";
        document.getElementById("hostUpdated").textContent = "Collected: --";
        document.getElementById("headerHostname").textContent = "--";

        setBadge("cpuStatusBadge", "unavailable");
        setBadge("ramStatusBadge", "unavailable");
        setBadge("diskStatusBadge", "unavailable");
        setBadge("networkStatusBadge", "unavailable");
        setSystemHealth("unavailable");

        renderNetworkTable(null);
        renderProcessTable("cpuProcessesBody", null, "cpu_percent", "%");
        renderProcessTable("ramProcessesBody", null, "rss_mib", " MiB");
    }

    function renderLiveMetrics(data) {
        const cpuPct = data ? data.cpu_usage_percent : null;
        const ram = data && data.ram ? data.ram : {};
        const disk = data && data.disk ? data.disk : {};
        const ramPct = ram.usage_percent;
        const diskPct = disk.usage_percent;

        document.getElementById("cpuValue").textContent = isValidNumber(cpuPct)
            ? cpuPct.toFixed(1) + "%"
            : "--";
        setBadge("cpuStatusBadge", getMetricStatus("cpu", cpuPct));

        document.getElementById("ramValue").textContent = isValidNumber(ramPct)
            ? ramPct.toFixed(1) + "%"
            : "--";
        document.getElementById("ramDetail").textContent =
            (isValidNumber(ram.used_gb) ? ram.used_gb.toFixed(2) : "--") +
            " / " +
            (isValidNumber(ram.total_gb) ? ram.total_gb.toFixed(2) : "--") +
            " GB";
        setBadge("ramStatusBadge", getMetricStatus("ram", ramPct));

        document.getElementById("diskValue").textContent = isValidNumber(diskPct)
            ? diskPct.toFixed(1) + "%"
            : "--";
        document.getElementById("diskDetail").textContent =
            (isValidNumber(disk.used_gb) ? disk.used_gb.toFixed(2) : "--") +
            " / " +
            (isValidNumber(disk.total_gb) ? disk.total_gb.toFixed(2) : "--") +
            " GB";
        setBadge("diskStatusBadge", getMetricStatus("disk", diskPct));

        const speeds = data && data.network && data.network.speeds ? data.network.speeds : null;
        if (speeds && Object.keys(speeds).length > 0) {
            let totalDown = 0;
            let totalUp = 0;
            let hasValidSpeed = false;
            const ifaceNames = Object.keys(speeds);
            ifaceNames.forEach(function (iface) {
                const entry = speeds[iface];
                if (entry && isValidNumber(entry.download_mib_s) && isValidNumber(entry.upload_mib_s)) {
                    totalDown += entry.download_mib_s;
                    totalUp += entry.upload_mib_s;
                    hasValidSpeed = true;
                }
            });

            if (hasValidSpeed) {
                document.getElementById("networkValue").textContent =
                    "\u2193 " + totalDown.toFixed(2) + " / \u2191 " + totalUp.toFixed(2) + " MiB/s";
                document.getElementById("networkDetail").textContent =
                    "Active interfaces: " + ifaceNames.length;
                setBadge("networkStatusBadge", "healthy", "Live");
            } else {
                document.getElementById("networkValue").textContent = "--";
                document.getElementById("networkDetail").textContent = "Active interfaces: --";
                setBadge("networkStatusBadge", "unavailable");
            }
        } else {
            document.getElementById("networkValue").textContent = "--";
            document.getElementById("networkDetail").textContent = "Active interfaces: 0";
            setBadge("networkStatusBadge", "unavailable");
        }

        const hostname = data && data.hostname ? data.hostname : "--";
        document.getElementById("headerHostname").textContent = hostname;
        document.getElementById("hostValue").textContent = hostname;

        if (data && data.collected_at) {
            const collectedDate = new Date(data.collected_at);
            document.getElementById("hostUpdated").textContent =
                "Collected: " + (Number.isNaN(collectedDate.getTime()) ? data.collected_at : collectedDate.toLocaleTimeString());
        } else {
            document.getElementById("hostUpdated").textContent = "Collected: --";
        }

        setSystemHealth(computeOverallHealth(cpuPct, ramPct, diskPct));
        renderNetworkTable(data ? data.network : null);
        renderProcessTable("cpuProcessesBody", data ? data.top_processes_by_cpu : null, "cpu_percent", "%");
        renderProcessTable("ramProcessesBody", data ? data.top_processes_by_ram : null, "rss_mib", " MiB");
    }

    function createCell(text) {
        const td = document.createElement("td");
        td.textContent = text;
        return td;
    }

    function renderNetworkTable(network) {
        const tbody = document.getElementById("networkTableBody");
        if (!tbody) return;
        tbody.innerHTML = "";

        const counters = network && network.counters ? network.counters : null;
        const speeds = network && network.speeds ? network.speeds : {};

        if (!counters || Object.keys(counters).length === 0) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");
            td.colSpan = 7;
            td.className = "empty-cell";
            td.textContent = "No network interface data available.";
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }

        Object.keys(counters).forEach(function (iface) {
            const c = counters[iface] || {};
            const s = speeds[iface] || {};
            const tr = document.createElement("tr");
            tr.appendChild(createCell(iface));
            tr.appendChild(createCell(isValidNumber(s.download_mib_s) ? s.download_mib_s.toFixed(2) : "--"));
            tr.appendChild(createCell(isValidNumber(s.upload_mib_s) ? s.upload_mib_s.toFixed(2) : "--"));
            tr.appendChild(createCell(isValidNumber(c.bytes_recv_mib) ? c.bytes_recv_mib.toFixed(2) : "--"));
            tr.appendChild(createCell(isValidNumber(c.bytes_sent_mib) ? c.bytes_sent_mib.toFixed(2) : "--"));
            tr.appendChild(createCell(isValidNumber(c.packets_recv) ? String(c.packets_recv) : "--"));
            tr.appendChild(createCell(isValidNumber(c.packets_sent) ? String(c.packets_sent) : "--"));
            tbody.appendChild(tr);
        });
    }

    function renderProcessTable(tbodyId, processes, valueKey, suffix) {
        const tbody = document.getElementById(tbodyId);
        if (!tbody) return;
        tbody.innerHTML = "";

        if (!Array.isArray(processes) || processes.length === 0) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");
            td.colSpan = 3;
            td.className = "empty-cell";
            td.textContent = "No process data available.";
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }

        processes.forEach(function (proc) {
            const tr = document.createElement("tr");
            tr.appendChild(createCell(proc && proc.pid !== undefined ? String(proc.pid) : "--"));
            tr.appendChild(createCell(proc && proc.name ? proc.name : "--"));
            const val = proc ? proc[valueKey] : null;
            tr.appendChild(createCell(isValidNumber(val) ? val.toFixed(2) + suffix : "--"));
            tbody.appendChild(tr);
        });
    }

    function applyView(viewName) {
        state.activeView = viewName || "overview";

        document.querySelectorAll(".nav-item").forEach(function (btn) {
            btn.classList.toggle("active", btn.getAttribute("data-view") === state.activeView);
        });

        const titleEl = document.getElementById("viewTitle");
        if (titleEl) {
            titleEl.textContent = VIEW_TITLES[state.activeView] || "System Overview";
        }

        const cardsSection = document.querySelector('[data-section="overview-cards"]');
        const chartsSection = document.querySelector('[data-section="charts"]');
        const networkLiveSection = document.querySelector('[data-section="network-live"]');
        const processesSection = document.querySelector('[data-section="processes"]');
        const chartCards = document.querySelectorAll("[data-chart-view]");

        if (state.activeView === "overview") {
            cardsSection.classList.remove("is-hidden");
            chartsSection.classList.remove("is-hidden");
            networkLiveSection.classList.remove("is-hidden");
            processesSection.classList.remove("is-hidden");
            chartCards.forEach(function (card) { card.classList.remove("is-hidden"); });
        } else if (state.activeView === "processes") {
            cardsSection.classList.add("is-hidden");
            chartsSection.classList.add("is-hidden");
            networkLiveSection.classList.add("is-hidden");
            processesSection.classList.remove("is-hidden");
        } else {
            cardsSection.classList.remove("is-hidden");
            chartsSection.classList.remove("is-hidden");
            processesSection.classList.add("is-hidden");
            networkLiveSection.classList.toggle("is-hidden", state.activeView !== "network");
            chartCards.forEach(function (card) {
                card.classList.toggle("is-hidden", card.getAttribute("data-chart-view") !== state.activeView);
            });
        }

        closeMobileSidebar();
    }

    function closeMobileSidebar() {
        const sidebar = document.getElementById("sidebar");
        const overlay = document.getElementById("sidebarOverlay");
        if (sidebar) sidebar.classList.remove("open");
        if (overlay) overlay.hidden = true;
    }

    function scheduleNextRefresh() {
        if (state.autoRefreshTimerId !== null) {
            clearTimeout(state.autoRefreshTimerId);
            state.autoRefreshTimerId = null;
        }
        const checkbox = document.getElementById("autoRefreshCheckbox");
        if (checkbox && checkbox.checked) {
            state.autoRefreshTimerId = setTimeout(function () {
                refreshDashboard();
            }, AUTO_REFRESH_MS);
        }
    }

    async function refreshHistoryOnly() {
        document.getElementById("historyRangeLabel").textContent = state.activeRange;
        try {
            const historyData = await global.MonitoringAPI.getHistoricalMetrics(state.activeRange, 1000);
            document.getElementById("historyCountLabel").textContent = String(historyData.count);
            document.getElementById("historyTzLabel").textContent = historyData.timezone || "--";
            global.MonitoringCharts.renderHistory(historyData.records, state.activeRange, null);
            return null;
        } catch (err) {
            document.getElementById("historyCountLabel").textContent = "--";
            document.getElementById("historyTzLabel").textContent = "--";
            global.MonitoringCharts.renderHistory([], state.activeRange, err.message);
            return "Historical DB error: " + err.message;
        }
    }

    async function refreshDashboard() {
        // Prevent overlapping refresh calls
        if (state.isRefreshing) {
            return;
        }

        state.isRefreshing = true;
        setLoadingState(true);

        const errors = [];

        try {
            const livePromise = global.MonitoringAPI.getCurrentMetrics()
                .then(function (liveData) {
                    setApiStatus(true, "API: Online");
                    renderLiveMetrics(liveData);
                    document.getElementById("lastRefreshText").textContent = new Date().toLocaleTimeString();
                })
                .catch(function (err) {
                    setApiStatus(false, "API: Unreachable");
                    renderUnavailableMetrics();
                    errors.push("Live metrics error: " + err.message);
                });

            const historyPromise = refreshHistoryOnly().then(function (histErr) {
                if (histErr) {
                    errors.push(histErr);
                }
            });

            await Promise.all([livePromise, historyPromise]);
            setErrorBanner(errors.length > 0 ? errors.join(" | ") : "");
        } finally {
            state.isRefreshing = false;
            setLoadingState(false);
            scheduleNextRefresh();
        }
    }

    function bindEvents() {
        document.querySelectorAll(".nav-item").forEach(function (btn) {
            btn.addEventListener("click", function () {
                applyView(btn.getAttribute("data-view"));
            });
        });

        document.querySelectorAll(".clickable-card").forEach(function (card) {
            card.addEventListener("click", function () {
                applyView(card.getAttribute("data-target-view"));
            });
        });

        document.querySelectorAll(".range-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const nextRange = btn.getAttribute("data-range");
                if (!nextRange || nextRange === state.activeRange) {
                    return;
                }
                state.activeRange = nextRange;
                document.querySelectorAll(".range-btn").forEach(function (item) {
                    item.classList.toggle("active", item === btn);
                });
                refreshHistoryOnly();
            });
        });

        const manualBtn = document.getElementById("manualRefreshBtn");
        if (manualBtn) {
            manualBtn.addEventListener("click", function () {
                refreshDashboard();
            });
        }

        const autoCheckbox = document.getElementById("autoRefreshCheckbox");
        if (autoCheckbox) {
            autoCheckbox.addEventListener("change", function () {
                scheduleNextRefresh();
            });
        }

        const menuBtn = document.getElementById("menuToggleBtn");
        const overlay = document.getElementById("sidebarOverlay");
        const sidebar = document.getElementById("sidebar");
        if (menuBtn && overlay && sidebar) {
            menuBtn.addEventListener("click", function () {
                sidebar.classList.add("open");
                overlay.hidden = false;
            });
            overlay.addEventListener("click", closeMobileSidebar);
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        if (global.MonitoringTheme) {
            global.MonitoringTheme.init();
        }
        bindEvents();
        applyView("overview");
        refreshDashboard();
    });
})(window);
