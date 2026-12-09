(function (global) {
    "use strict";

    async function fetchJson(url, timeoutMs) {
        const controller = new AbortController();
        const timeoutId = setTimeout(function () {
            controller.abort();
        }, timeoutMs);

        try {
            const response = await fetch(url, {
                method: "GET",
                headers: { Accept: "application/json" },
                signal: controller.signal,
            });

            if (!response.ok) {
                let detail = "HTTP " + response.status;
                try {
                    const errBody = await response.json();
                    if (errBody && errBody.detail) {
                        detail = errBody.detail;
                    }
                } catch (_parseErr) {
                    // Ignore non-JSON error payloads
                }
                const err = new Error(detail);
                err.status = response.status;
                throw err;
            }

            return await response.json();
        } catch (err) {
            if (err && err.name === "AbortError") {
                throw new Error("Request timed out (" + Math.round(timeoutMs / 1000) + "s).");
            }
            throw err;
        } finally {
            clearTimeout(timeoutId);
        }
    }

    global.MonitoringAPI = {
        getHealth: function () {
            return fetchJson("/health", 5000);
        },
        getCurrentMetrics: function () {
            return fetchJson("/metrics", 12000);
        },
        getHistoricalMetrics: function (range, limit) {
            const params = new URLSearchParams({
                range: range || "1h",
                limit: String(limit || 1000),
            });
            return fetchJson("/metrics/history?" + params.toString(), 8000);
        },
    };
})(window);
