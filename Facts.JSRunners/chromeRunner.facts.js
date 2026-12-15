// Integration facts for ChutzpahJSRunners/Chrome/chutzpahRunner.js, run against real Chrome.
// Usage: node chromeRunner.facts.js [filter]
// CHUTZPAH_NODE_MODULES overrides where puppeteer-core is loaded from (default: Chutzpah/Node/packages/node_modules).
// CHROME_PATH overrides the Chrome executable.

'use strict';

const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const url = require('url');

const repoRoot = path.resolve(__dirname, '..');
const fixtures = path.join(__dirname, 'fixtures');
const nodeModules = process.env.CHUTZPAH_NODE_MODULES || path.join(repoRoot, 'Chutzpah', 'Node', 'packages', 'node_modules');

// Longer than puppeteer's 30 second defaults for launching Chrome and loading a page.
const slowerThanDefaultTimeoutMs = 35000;

function findChrome() {
    const candidates = [process.env.CHROME_PATH].concat(
        [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']]
            .filter(Boolean)
            .map(prefix => path.join(prefix, 'Google', 'Chrome', 'Application', 'chrome.exe')));
    return candidates.find(candidate => candidate && fs.existsSync(candidate));
}

function fileUrl(file) {
    return url.pathToFileURL ? url.pathToFileURL(file).href : 'file:///' + file.replace(/\\/g, '/');
}

// Runs the probe framework against testFile and returns the exit code and the events the runner wrote.
function runProbe(testFile, options) {
    options = options || {};
    const args = [path.join(fixtures, 'probeRunner.js'), testFile, 'execution', '10000', 'true', 'false'];
    if (options.chromePath) {
        args.push(options.chromePath);
    }

    return new Promise((resolve, reject) => {
        const child = childProcess.spawn(process.execPath, args, {
            env: Object.assign({}, process.env, { NODE_PATH: nodeModules }, options.env)
        });
        let stdout = '';
        child.stdout.on('data', data => { stdout += data; });
        child.stderr.on('data', data => { stdout += data; });

        const killTimer = setTimeout(() => child.kill(), 180000);
        child.on('error', reject);
        child.on('exit', code => {
            clearTimeout(killTimer);
            const events = stdout.split(/\r?\n/)
                .map(line => /^#_#(\w+)#_# (.*)$/.exec(line))
                .filter(Boolean)
                .map(match => JSON.parse(match[2]));
            resolve({ code: code, events: events, output: stdout });
        });
    });
}

function messages(result, type) {
    return result.events
        .filter(e => e.type === type)
        .map(e => type === 'Error' ? e.error.message : e.log.message);
}

function assertProbeRanAfterSetup(result) {
    const probe = messages(result, 'Log').filter(m => m.indexOf('PROBE ') === 0);
    assert.deepStrictEqual(probe, ['PROBE setup-before-run'], result.output);
    assert.strictEqual(result.code, 0, result.output);
}

function compileSlowChrome() {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chutzpah-slowchrome-'));
    const exe = path.join(outDir, 'SlowChrome.exe');
    const csc = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    childProcess.execFileSync(csc, ['/nologo', '/out:' + exe, path.join(fixtures, 'SlowChrome.cs')]);
    return exe;
}

const facts = [
    {
        name: 'framework setup finishes before the test run starts when a resource load starts setup first',
        run: async () => {
            assertProbeRanAfterSetup(await runProbe(fileUrl(path.join(fixtures, 'slowSetup.html'))));
        }
    },
    {
        name: 'a test page that takes longer than 30 seconds to load still runs',
        run: async () => {
            const page = fs.readFileSync(path.join(fixtures, 'basic.html'));
            const server = http.createServer((request, response) => {
                setTimeout(() => response.end(page), slowerThanDefaultTimeoutMs);
            });
            await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
            try {
                const result = await runProbe('http://127.0.0.1:' + server.address().port + '/basic.html');
                assertProbeRanAfterSetup(result);
            } finally {
                server.close();
            }
        }
    },
    {
        name: 'Chrome that takes longer than 30 seconds to start still runs the tests',
        run: async () => {
            const slowChrome = compileSlowChrome();
            try {
                const result = await runProbe(fileUrl(path.join(fixtures, 'basic.html')), {
                    chromePath: slowChrome,
                    env: { SLOW_CHROME_TARGET: findChrome(), SLOW_CHROME_DELAY_MS: String(slowerThanDefaultTimeoutMs) }
                });
                assertProbeRanAfterSetup(result);
            } finally {
                fs.unlinkSync(slowChrome);
                fs.rmdirSync(path.dirname(slowChrome));
            }
        }
    },
    {
        name: 'a runner failure is reported as an error event naming the cause',
        run: async () => {
            const missingChrome = path.join(os.tmpdir(), 'no-such-chrome', 'chrome.exe');
            const result = await runProbe(fileUrl(path.join(fixtures, 'basic.html')), { chromePath: missingChrome });
            assert.strictEqual(result.code, 2, result.output);
            const errors = messages(result, 'Error');
            assert.ok(errors.some(m => m.indexOf(missingChrome) >= 0), 'No error event names ' + missingChrome + '\n' + result.output);
        }
    }
];

(async function () {
    const filter = process.argv[2];
    let failed = 0;
    for (const fact of facts.filter(f => !filter || f.name.indexOf(filter) >= 0)) {
        const started = Date.now();
        try {
            await fact.run();
            console.log('PASS ' + fact.name + ' (' + (Date.now() - started) + ' ms)');
        } catch (e) {
            failed++;
            console.log('FAIL ' + fact.name + ' (' + (Date.now() - started) + ' ms)\n' + (e.stack || e));
        }
    }
    process.exit(failed ? 1 : 0);
})();
