(function (global) {
    "use strict";

    const STORAGE_KEY = "lmp-theme";

    function updateToggleButton(theme) {
        const iconEl = document.getElementById("themeToggleIcon");
        const btnEl = document.getElementById("themeToggleBtn");
        if (!iconEl || !btnEl) {
            return;
        }
        if (theme === "dark") {
            iconEl.textContent = "\u2600";
            btnEl.setAttribute("title", "Switch to Light theme");
        } else {
            iconEl.textContent = "\u263E";
            btnEl.setAttribute("title", "Switch to Dark theme");
        }
    }

    function applyTheme(theme) {
        const normalized = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", normalized);
        updateToggleButton(normalized);
        try {
            localStorage.setItem(STORAGE_KEY, normalized);
        } catch (_err) {
            // Ignore storage errors in restricted contexts
        }
        if (global.MonitoringCharts && typeof global.MonitoringCharts.refreshTheme === "function") {
            global.MonitoringCharts.refreshTheme();
        }
    }

    function initTheme() {
        let saved = "light";
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored === "dark" || stored === "light") {
                saved = stored;
            }
        } catch (_err) {
            saved = "light";
        }

        applyTheme(saved);

        const toggleBtn = document.getElementById("themeToggleBtn");
        if (toggleBtn) {
            toggleBtn.addEventListener("click", function () {
                const current = document.documentElement.getAttribute("data-theme");
                applyTheme(current === "dark" ? "light" : "dark");
            });
        }
    }

    global.MonitoringTheme = {
        init: initTheme,
    };
})(window);
