import assert from "node:assert/strict";
import { test } from "node:test";
import {
	app,
	cli,
	exitProcess,
	getCliMatches,
	process as vulpiProcess,
	relaunchProcess,
	VulpiError,
} from "@vulpi-apps/api";
import { createMockBridge } from "@vulpi-apps/test";

test("process.exit and process.relaunch invoke exact V commands and validate inputs (#286)", async () => {
	const calls = [];
	const mock = createMockBridge({
		"process.exit": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push(["process.exit", parsed]);
			return JSON.stringify({ ok: true, code: parsed.code });
		},
		"process.relaunch": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push(["process.relaunch", parsed]);
			const args = parsed.args ?? [];
			return JSON.stringify({
				ok: true,
				executable: "/usr/bin/myapp",
				args,
				argv: ["/usr/bin/myapp", ...args],
			});
		},
	});
	const uninstall = mock.install();
	try {
		const exitRes = await vulpiProcess.exit(42);
		assert.deepEqual(exitRes, { ok: true, code: 42 });

		const exitDefault = await exitProcess();
		assert.deepEqual(exitDefault, { ok: true, code: 0 });

		const relRes = await vulpiProcess.relaunch({ args: ["--updated"] });
		assert.equal(relRes.ok, true);
		assert.deepEqual(relRes.argv, ["/usr/bin/myapp", "--updated"]);

		const relDefault = await app.relaunch();
		assert.deepEqual(relDefault.argv, ["/usr/bin/myapp"]);

		assert.deepEqual(calls, [
			["process.exit", { code: 42 }],
			["process.exit", { code: 0 }],
			["process.relaunch", { args: ["--updated"] }],
			["process.relaunch", {}],
		]);

		await assert.rejects(() => exitProcess(1.5), (err) => err instanceof VulpiError);
		await assert.rejects(
			() => relaunchProcess({ args: /** @type {any} */ ([123]) }),
			(err) => err instanceof VulpiError,
		);
	} finally {
		uninstall();
	}
});

test("cli.matches retrieves initial and second-launch parsed CLI arguments (#277)", async () => {
	const mock = createMockBridge({
		"cli.matches": (payload) => {
			if (payload && String(payload).trim().length > 0) {
				const parsed = JSON.parse(String(payload));
				return JSON.stringify({
					args: {
						minimized: { value: false, occurrences: 0 },
					},
					subcommand: {
						name: "open",
						matches: {
							args: {
								files: { value: parsed.args, occurrences: parsed.args.length },
							},
							subcommand: null,
						},
					},
				});
			}
			return JSON.stringify({
				args: {
					minimized: { value: true, occurrences: 1 },
					file: { value: "notes.md", occurrences: 1 },
				},
				subcommand: null,
			});
		},
	});
	const uninstall = mock.install();
	try {
		const initial = await cli.getMatches();
		assert.equal(initial.args.minimized.value, true);
		assert.equal(initial.args.file.value, "notes.md");
		assert.equal(initial.subcommand, null);

		const second = await getCliMatches({ args: ["a.md", "b.md"] });
		assert.equal(second.subcommand?.name, "open");
		assert.deepEqual(second.subcommand?.matches.args.files.value, ["a.md", "b.md"]);

		const viaApp = await app.cliMatches();
		assert.equal(viaApp.args.minimized.occurrences, 1);

		await assert.rejects(
			() => getCliMatches({ args: /** @type {any} */ ("--bad") }),
			(err) => err instanceof VulpiError,
		);
	} finally {
		uninstall();
	}
});
