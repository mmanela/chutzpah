// Drives the Chrome chutzpahRunner with a minimal test framework. onPageLoaded logs whether
// framework setup finished before the test run started. Page-side settings come from the page.

(async function () {
    const chutzpahRunner = require('../../Chutzpah/ChutzpahJSRunners/Chrome/chutzpahRunner.js');

    await chutzpahRunner.runner(
        function onInitialized() { },
        function onPageLoaded() {
            console.log('PROBE ' + (window.__probeSetupDone ? 'setup-before-run' : 'run-before-setup'));
            window.__probeDone = true;
        },
        function isFrameworkLoaded() {
            var delay = window.__probeSetupDelay || 0;
            return new Promise(function (resolve) { setTimeout(function () { resolve(true); }, delay); });
        },
        function onFrameworkLoaded() { window.__probeSetupDone = true; },
        function isTestingDone() { return !!window.__probeDone; });
})();
