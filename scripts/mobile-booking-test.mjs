#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const mobile = join(root, "apps/mobile");
const reactNative = join(mobile, "react-native");
const booking = join(mobile, "maestro/booking.yaml");
const targets = [
	{ id: "native-android", platform: "android", app: "dev.demoota.android", project: join(mobile, "native-android"), flow: booking },
	{ id: "native-ios", platform: "ios", app: "dev.demoota.ios", project: join(mobile, "native-ios"), flow: booking },
	{ id: "react-native-android", platform: "android", app: "dev.demoota.reactnative", project: reactNative, flow: booking },
	{ id: "react-native-ios", platform: "ios", app: "dev.demoota.reactnative", project: reactNative, flow: booking },
];
const { values } = parseArgs({ options: { target: { type: "string" }, help: { type: "boolean", short: "h" } } });
const usage = "node scripts/mobile-booking-test.mjs --target " + [...targets.map(t => t.id), "all"].join("|") + " (comma-separated targets are allowed)";
if (values.help) { console.log(usage); process.exit(0); }
const requestedTargets = values.target === "all" ? targets.map(t => t.id) : (values.target ?? "").split(",").filter(Boolean);
const selected = targets.filter(t => requestedTargets.includes(t.id));
assert(selected.length, usage);
assert.equal(selected.length, requestedTargets.length, `Unknown target in ${values.target}. ${usage}`);

const artifacts = mkdtempSync(join(tmpdir(), "travel-booking-"));
console.log("Booking test artifacts:", artifacts);
const env = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1", EXPO_NO_TELEMETRY: "1" };
const run = (bin, args, cwd = root) => execFileSync(bin, args, { cwd, env, stdio: "inherit" });
const read = (bin, args) => execFileSync(bin, args, { cwd: root, env, encoding: "utf8" }).trim();
const cleanup = [];
let disposing;
function dispose() {
	if (disposing) return disposing;
	disposing = (async () => {
	for (const fn of cleanup.splice(0).reverse()) {
		try { await fn(); } catch (error) { console.error("Cleanup:", error.message); }
	}
	})();
	return disposing;
}
for (const signal of ["SIGTERM", "SIGINT"]) {
	process.once(signal, () => {
		process.exitCode = signal === "SIGINT" ? 130 : 143;
		void dispose().finally(() => process.exit());
	});
}

function deviceFor(platform) {
	const devices = platform === "android"
		? read("adb", ["devices"]).split("\n").filter(l => /\tdevice$/.test(l)).map(l => l.split("\t")[0])
		: Object.values(JSON.parse(read("xcrun", ["simctl", "list", "devices", "booted", "-j"])).devices)
			.flat().filter(d => d.state === "Booted").map(d => d.udid);
	const requested = platform === "android" ? process.env.ANDROID_SERIAL : process.env.IOS_SIMULATOR_UDID;
	if (requested && devices.includes(requested)) return requested;
	if (!requested && devices.length === 1) return devices[0];
	throw new Error(`Choose one booted ${platform} device with ${platform === "android" ? "ANDROID_SERIAL" : "IOS_SIMULATOR_UDID"}: ${devices.join(", ")}`);
}

async function waitFor(label, check, timeout = 120_000) {
	const until = Date.now() + timeout;
	let lastError;
	do {
		try { if (await check()) return; } catch (error) { lastError = error; }
		await delay(500);
	} while (Date.now() < until);
	throw new Error(`Timed out waiting for ${label}`, { cause: lastError });
}

async function startBackend() {
	const image = read("docker", ["build", "-q", "-f", "docker/Dockerfile.java", "."]);
	const container = read("docker", ["run", "--rm", "-d", "-p", "127.0.0.1::8080", image]);
	cleanup.push(() => {
		try {
			const logs = execFileSync("docker", ["logs", container], { cwd: root, env, encoding: "utf8" });
			writeFileSync(join(artifacts, "java-backend.log"), logs);
		} finally {
			read("docker", ["stop", container]);
		}
	});
	const port = read("docker", ["port", container, "8080/tcp"]).split(":").pop();
	const url = "http://127.0.0.1:" + port;
	console.log("Java image", image, "container", container, "at", url);
	await waitFor("Java search API", async () => {
		const response = await fetch(url + "/api/flights/search", {
			method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
			signal: AbortSignal.timeout(3000),
		});
		return response.status === 400 && response.headers.get("content-type")?.includes("application/json");
	});
	return { image, container, port, url };
}

async function startMetro(url, device) {
	const socket = createServer().listen(0, "127.0.0.1");
	await once(socket, "listening");
	const port = socket.address().port;
	await new Promise(resolve => socket.close(resolve));
	if (device) run("adb", ["-s", device, "reverse", "tcp:" + port, "tcp:" + port]);
	if (device) cleanup.push(() => read("adb", ["-s", device, "reverse", "--remove", "tcp:" + port]));
	const metro = spawn(join(reactNative, "node_modules/.bin/expo"),
		["start", "--localhost", "--dev-client", "--port", String(port)], {
		cwd: reactNative, stdio: ["ignore", "inherit", "inherit"],
		env: { ...env, CI: "1", EXPO_PUBLIC_TRAVEL_API_URL: url },
	});
	cleanup.push(async () => {
		if (metro.exitCode !== null || metro.signalCode !== null) return;
		metro.kill("SIGINT");
		await Promise.race([once(metro, "exit"), delay(5000)]);
		if (metro.exitCode === null && metro.signalCode === null) metro.kill("SIGKILL");
	});
	await waitFor("Metro", async () => {
		if (metro.exitCode !== null) throw new Error("Metro exited: " + metro.exitCode);
		return (await (await fetch(`http://127.0.0.1:${port}/status`)).text()) === "packager-status:running";
	});
	return port;
}

async function openDevClient(t, device, port) {
	const response = await fetch(`http://127.0.0.1:${port}/_expo/open?platform=${t.platform}&runtime=custom`);
	assert(response.ok, `Expo could not create a ${t.platform} development URL: ${response.status}`);
	const launch = await response.json();
	assert.equal(launch.appId, t.app, `Expo returned the wrong ${t.platform} app id`);
	assert(launch.url, `Expo did not return a ${t.platform} development URL`);
	if (t.platform === "android") {
		run("adb", ["-s", device, "shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-p", t.app,
			"-d", launch.url.replaceAll("&", "\\&")]);
	} else {
		run("xcrun", ["simctl", "openurl", device, launch.url]);
	}
}

function buildAndInstall(t, device) {
	const rn = t.project === reactNative;
	if (rn) {
		run("npx", ["--no-install", "expo", "prebuild", "--platform", t.platform, "--no-install"], t.project);
	}
	if (t.platform === "android") {
		const cwd = rn ? join(t.project, "android") : t.project;
		const flags = rn ? ["-PreactNativeArchitectures=" + read("adb", ["-s", device, "shell", "getprop", "ro.product.cpu.abi"])] : [];
		run("./gradlew", ["assembleDebug", ...flags], cwd);
		run("adb", ["-s", device, "install", "-r", join(cwd, "app/build/outputs/apk/debug/app-debug.apk")]);
	} else {
		if (rn) run("pod", ["install"], join(t.project, "ios"));
		const derived = join(t.project, rn ? "ios/build/DerivedData" : "build");
		const scheme = rn ? "TravelOTA" : "NativeTravel";
		const source = rn ? ["-workspace", "ios/TravelOTA.xcworkspace"] : ["-project", "NativeTravel.xcodeproj"];
		run("xcodebuild", ["-quiet", ...source, "-scheme", scheme, "-configuration", "Debug", "-destination",
			"id=" + device, "-derivedDataPath", derived, "CODE_SIGNING_ALLOWED=NO", "build"], t.project);
		run("xcrun", ["simctl", "install", device, join(derived, "Build/Products/Debug-iphonesimulator/" + scheme + ".app")]);
	}
}

async function maestro(t, device, url, metroPort, flow = t.flow) {
	const name = flow === t.flow ? t.id : "native-android-empty";
	const dir = join(artifacts, name);
	mkdirSync(dir);
	const args = ["test", "--device", device, "--platform", t.platform, "--format", "JUNIT", "--output", join(dir, "junit.xml"),
		"--test-output-dir", dir, "-e", "APP_ID=" + t.app, "-e", "TRAVEL_URL=" + url,
		"-e", "RECORD_VIDEO=" + (flow === t.flow && t.id === "native-android" ? "yes" : "no"),
		"-e", "LAUNCH_APP=" + (metroPort ? "no" : "yes"), flow];
	const child = spawn("maestro", args, { env, cwd: dir, stdio: "inherit" });
	const stop = async () => {
		if (child.exitCode !== null || child.signalCode !== null) return;
		child.kill("SIGINT");
		await Promise.race([once(child, "exit"), delay(5000)]);
		if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
	};
	cleanup.push(stop);
	const [code] = await once(child, "exit");
	const cleanupIndex = cleanup.indexOf(stop);
	if (cleanupIndex >= 0) cleanup.splice(cleanupIndex, 1);
	assert.equal(code, 0, name + " failed. See " + dir);
}

async function verifyEmpty(t, device) {
	const departureDates = [];
	const server = createServer((req, res) => {
		if (req.method !== "POST" || req.url !== "/api/flights/search") { res.writeHead(404).end(); return; }
		let body = "";
		req.setEncoding("utf8");
		req.on("data", chunk => { body += chunk; });
		req.on("end", () => {
			departureDates.push(JSON.parse(body).departureDate);
			res.writeHead(200, { "Content-Type": "application/json" }).end('{"flights":[]}');
		});
	}).listen(0, "127.0.0.1");
	await once(server, "listening");
	try {
		const port = server.address().port;
		await maestro(t, device, "http://10.0.2.2:" + port, null, join(mobile, "maestro/empty-search.yaml"));
		assert(departureDates.length > 0, "The empty-results fixture did not receive a search");
		for (const value of departureDates) {
			assert.match(value, /^\d{4}-\d{2}-\d{2}$/, "Expected an ISO departure date");
			const departure = new Date(value + "T12:00:00");
			const today = new Date();
			today.setHours(0, 0, 0, 0);
			assert(departure > today, `Expected future departure date, received ${value}`);
		}
		return { target: t.id, searches: departureDates.length, departureDates };
	} finally { server.close(); }
}

async function main() {
	const devices = new Map([...new Set(selected.map(t => t.platform))].map(p => [p, deviceFor(p)]));
	const backend = await startBackend();
	const runEvidence = { backend, bookings: [], emptyState: null };
	const metroPorts = new Map();
	for (const t of selected) {
		const device = devices.get(t.platform);
		const rn = t.project === reactNative;
		if (rn && !existsSync(join(reactNative, "node_modules/.bin/expo"))) run("npm", ["ci"], reactNative);
		if (rn) run("npm", ["run", "typecheck"], reactNative);
		buildAndInstall(t, device);
		if (rn && !metroPorts.has(t.platform)) {
			const port = await startMetro(backend.url, t.platform === "android" ? device : null);
			metroPorts.set(t.platform, port);
		}
		const metroPort = metroPorts.get(t.platform);
		if (rn) await openDevClient(t, device, metroPort);
		if (rn && t.platform === "android") {
			run("adb", ["-s", device, "reverse", "--no-rebind", "tcp:" + backend.port, "tcp:" + backend.port]);
			cleanup.push(() => read("adb", ["-s", device, "reverse", "--remove", "tcp:" + backend.port]));
		}
		const url = t.platform === "android" && !rn ? "http://10.0.2.2:" + backend.port : backend.url;
		try {
			await maestro(t, device, url, rn ? metroPort : null);
		} catch (error) {
			const { payments, notifications } = await (await fetch(backend.url + "/__sandbox/deliveries")).json();
			writeFileSync(join(artifacts, t.id + "-backend-deliveries.json"), JSON.stringify({
				payments: payments.map(({ bookingId, status, amount, currency }) => ({ bookingId, status, amount, currency })),
				notifications: notifications.map(({ bookingId, type, confirmationNumber }) => ({ bookingId, type, confirmationNumber })),
			}, null, 2));
			throw error;
		}
		const { payments, notifications } = await (await fetch(backend.url + "/__sandbox/deliveries")).json();
		const notification = notifications.at(-1);
		assert(notification && !runEvidence.bookings.some(r => r.bookingId === notification.bookingId), "Expected a new confirmation in this Java container");
		assert(payments.some(p => p.bookingId === notification.bookingId && p.status === "AUTHORIZED"), "Expected matching sandbox authorization");
		const evidence = { target: t.id, device, bookingId: notification.bookingId, confirmation: notification.confirmationNumber };
		runEvidence.bookings.push(evidence);
		console.log("PASS", evidence);
		writeFileSync(join(artifacts, "bookings.json"), JSON.stringify(runEvidence, null, 2));
		if (t.id === "native-android") {
			runEvidence.emptyState = await verifyEmpty(t, device);
			writeFileSync(join(artifacts, "bookings.json"), JSON.stringify(runEvidence, null, 2));
		}
	}
	console.log("PASS. Booking test artifacts:", artifacts);
}

try {
	await main();
} finally {
	await dispose();
}
