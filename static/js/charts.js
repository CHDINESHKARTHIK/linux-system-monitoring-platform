(function (global) {
    "use strict";

    const chartInstances = {
        cpu: null,
        ram: null,
        disk: null,
    };

    let lastRecords = [];
    let lastRange = "1h";
    let lastHistoryError = null;

    function getThemeColors() {
        const styles = getComputedStyle(document.documentElement);
        return {
            accent: styles.getPropertyValue("--accent").trim() || "#2563eb",
            accentSecondary: styles.getPropertyValue("--accent-secondary").trim() || "#0ea5e9",
            healthy: styles.getPropertyValue("--healthy").trim() || "#16a34a",
            grid: styles.getPropertyValue("--chart-grid").trim() || "rgba(148, 163, 184, 0.25)",
            tick: styles.getPropertyValue("--chart-tick").trim() || "#475569",
        };
    }

    function formatTimestampLabel(isoString, range) {
        if (!isoString) {
            return "--";
        }
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) {
            return isoString;
        }
        if (range === "24h" || range === "7d") {
            return date.toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            });
        }
        return date.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        });
    }

    function buildChartConfig(label, color, colors) {
        return {
            type: "line",
            data: {
                labels: [],
                datasets: [
                    {
                        label: label,
                        data: [],
                        borderColor: color,
                        backgroundColor: color + "22",
                        fill: true,
                        tension: 0.25,
                        pointRadius: 2,
                        pointHoverRadius: 5,
                        borderWidth: 2,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: "index",
                    intersect: false,
                },
                plugins: {
                    legend: {
                        display: false,
                    },
                    tooltip: {
                        callbacks: {
                            label: function (ctx) {
                                const val = ctx.parsed.y;
                                if (val === null || val === undefined) {
                                    return label + ": Unavailable";
                                }
                                return label + ": " + val.toFixed(2) + "%";
                            },
                        },
                    },
                },
                scales: {
                    x: {
                        ticks: {
                            color: colors.tick,
                            maxTicksLimit: 6,
                        },
                        grid: {
                            color: colors.grid,
                        },
                    },
                    y: {
                        min: 0,
                        max: 100,
                        ticks: {
                            color: colors.tick,
                            callback: function (value) {
                                return value + "%";
                            },
                        },
                        grid: {
                            color: colors.grid,
                        },
                    },
                },
            },
        };
    }

    function setEmptyOverlay(elementId, message) {
        const el = document.getElementById(elementId);
        if (!el) {
            return;
        }
        if (message) {
            el.textContent = message;
            el.hidden = false;
        } else {
            el.hidden = true;
        }
    }

    function renderSingleChart(key, canvasId, emptyId, label, color, labels, values, emptyMessage) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) {
            return;
        }

        if (typeof global.Chart === "undefined") {
            setEmptyOverlay(
                emptyId,
                "Chart.js could not be loaded (CDN requires internet access). Live cards and tables remain active."
            );
            return;
        }

        const hasData = values.some(function (v) {
            return typeof v === "number" && Number.isFinite(v);
        });

        if (!hasData) {
            setEmptyOverlay(emptyId, emptyMessage);
        } else {
            setEmptyOverlay(emptyId, null);
        }

        const colors = getThemeColors();
        if (!chartInstances[key]) {
            chartInstances[key] = new global.Chart(
                canvas.getContext("2d"),
                buildChartConfig(label, color, colors)
            );
        }

        const chart = chartInstances[key];
        chart.data.labels = labels;
        chart.data.datasets[0].data = values;
        chart.data.datasets[0].borderColor = color;
        chart.data.datasets[0].backgroundColor = color + "22";
        chart.options.scales.x.ticks.color = colors.tick;
        chart.options.scales.x.grid.color = colors.grid;
        chart.options.scales.y.ticks.color = colors.tick;
        chart.options.scales.y.grid.color = colors.grid;
        chart.update("none");
    }

    function renderHistory(records, range, errorMessage) {
        lastRecords = Array.isArray(records) ? records : [];
        lastRange = range || "1h";
        lastHistoryError = errorMessage || null;

        const colors = getThemeColors();
        const labels = lastRecords.map(function (row) {
            return formatTimestampLabel(row.recorded_at, lastRange);
        });

        const cpuValues = lastRecords.map(function (row) { return row.cpu_usage_percent; });
        const ramValues = lastRecords.map(function (row) { return row.ram_usage_percent; });
        const diskValues = lastRecords.map(function (row) { return row.disk_usage_percent; });

        const defaultEmpty = lastHistoryError
            ? "Historical metrics unavailable: " + lastHistoryError
            : "No historical records available for the " + lastRange + " range yet.";

        renderSingleChart("cpu", "cpuChart", "cpuChartEmpty", "CPU Usage", colors.accent, labels, cpuValues, defaultEmpty);
        renderSingleChart("ram", "ramChart", "ramChartEmpty", "RAM Usage", colors.accentSecondary, labels, ramValues, defaultEmpty);
        renderSingleChart("disk", "diskChart", "diskChartEmpty", "Disk Usage", colors.healthy, labels, diskValues, defaultEmpty);
    }

    global.MonitoringCharts = {
        renderHistory: renderHistory,
        refreshTheme: function () {
            renderHistory(lastRecords, lastRange, lastHistoryError);
        },
    };
})(window);
