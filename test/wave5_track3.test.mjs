import assert from "node:assert/strict";
import { test } from "node:test";
import { VulpiError } from "@vulpi-apps/api";
import {
	cancel as cancelNfc,
	isAvailable as isNfcAvailable,
	mimeRecord,
	nfc,
	scan as scanNfc,
	textRecord,
	uriRecord,
	write as writeNfc,
} from "@vulpi-apps/plugin-nfc";
import {
	activeNotifications,
	cancelAllNotifications,
	cancelNotifications,
	createChannel,
	listChannels,
	notification,
	onNotificationReply,
	pendingNotifications,
	registerActionTypes,
	removeActiveNotifications,
	removeAllActiveNotifications,
	removeChannel,
	scheduleNotification,
	sendNotification,
} from "@vulpi-apps/plugin-notification";
import { nfc as sdkNfc } from "@vulpi-apps/sdk/nfc";
import { createMockBridge } from "@vulpi-apps/test";

test("@vulpi-apps/plugin-nfc wraps is_available, scan, write, cancel, and NDEF record helpers (#278)", async () => {
	assert.equal(typeof sdkNfc.scan, "function");
	const mock = createMockBridge({
		"nfc.is_available": () =>
			JSON.stringify({
				available: true,
				enabled: true,
				status: "available",
				supports_read: true,
				supports_write: true,
				reason: "",
			}),
		"nfc.scan": (payload) => {
			const opts = JSON.parse(String(payload));
			assert.equal(opts.timeout_ms, 5000);
			return JSON.stringify({
				id: "04a1b2c3",
				tech_list: ["Ndef", "IsoDep"],
				writable: true,
				max_size: 512,
				records: [
					{ tnf: 1, record_type: "T", text: "Vulpi Badge", language: "en" },
					{ tnf: 1, record_type: "U", uri: "https://vulpi.dev" },
				],
			});
		},
		"nfc.write": (payload) => {
			const opts = JSON.parse(String(payload));
			assert.equal(opts.records.length, 3);
			assert.equal(opts.make_read_only, false);
			return JSON.stringify({
				written: true,
				bytes_written: 64,
				tag_id: "04a1b2c3",
			});
		},
		"nfc.cancel": () => JSON.stringify({ cancelled: true }),
	});
	const uninstall = mock.install();
	try {
		const avail = await isNfcAvailable();
		assert.equal(avail.available, true);
		assert.equal(avail.status, "available");

		const tag = await scanNfc({ timeoutMs: 5000, alertMessage: "Tap tag" });
		assert.equal(tag.id, "04a1b2c3");
		assert.equal(tag.records.length, 2);
		assert.equal(tag.records[0].text, "Vulpi Badge");

		const wres = await writeNfc({
			records: [
				textRecord("Hello", "en"),
				uriRecord("https://vulpi.dev"),
				mimeRecord("application/json", "e30="),
			],
			makeReadOnly: false,
		});
		assert.equal(wres.written, true);
		assert.equal(wres.bytes_written, 64);

		assert.equal(await cancelNfc(), true);
		assert.equal(typeof nfc.write, "function");

		await assert.rejects(
			writeNfc({ records: [] }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});

test("@vulpi-apps/plugin-notification wraps rich send, scheduling, channels, replies, and management (#281)", async () => {
	const mock = createMockBridge({
		"notification.send": (raw) => {
			const p = JSON.parse(String(raw));
			assert.equal(p.sound, "message-new-instant");
			assert.equal(p.image, "/tmp/preview.png");
			assert.equal(p.group, "chat-1");
			assert.equal(p.channel_id, "messages");
			return JSON.stringify({
				id: p.id ?? "n-1",
				state: "submitted",
				scheduled: false,
				trigger_at: 0,
				os_scheduled: false,
				unsupported_fields: ["channel_id"],
				warnings: ["unsupported notification fields on linux: channel_id"],
			});
		},
		"notification.schedule": (raw) => {
			const p = JSON.parse(String(raw));
			assert.equal(p.schedule.every, "day");
			return JSON.stringify({
				id: "sched-1",
				state: "scheduled",
				scheduled: true,
				trigger_at: 1900000000000,
				os_scheduled: true,
				unsupported_fields: [],
			});
		},
		"notification.pending": () =>
			JSON.stringify([
				{
					id: "sched-1",
					title: "Standup",
					body: "Daily",
					channel_id: "",
					group: "",
					schedule: { every: "day", repeats: true },
					trigger_at: 1900000000000,
					os_scheduled: true,
				},
			]),
		"notification.cancel": (raw) => {
			const p = JSON.parse(String(raw));
			return JSON.stringify({ cancelled: p.ids.length });
		},
		"notification.cancel_all": () => JSON.stringify({ cancelled: 2 }),
		"notification.active": () =>
			JSON.stringify([
				{
					id: "n-1",
					title: "Hello",
					body: "World",
					channel_id: "messages",
					group: "chat-1",
					delivered_at: 1800000000000,
				},
			]),
		"notification.remove_active": (raw) => {
			const p = JSON.parse(String(raw));
			return JSON.stringify({ removed: p.ids.length });
		},
		"notification.remove_all_active": () => JSON.stringify({ removed: 1 }),
		"notification.create_channel": (raw) => String(raw),
		"notification.list_channels": () =>
			JSON.stringify([{ id: "messages", name: "Messages", importance: "high" }]),
		"notification.remove_channel": () => JSON.stringify({ removed: true }),
		"notification.register_action_types": (raw) => {
			const p = JSON.parse(String(raw));
			return JSON.stringify(p.types);
		},
	});
	const uninstall = mock.install();
	try {
		const sent = await sendNotification({
			id: "n-1",
			title: "New message",
			body: "Hi there",
			sound: "message-new-instant",
			image: "/tmp/preview.png",
			group: "chat-1",
			channelId: "messages",
		});
		assert.equal(sent.id, "n-1");
		assert.deepEqual(sent.unsupported_fields, ["channel_id"]);

		const sched = await scheduleNotification({
			title: "Standup",
			body: "Daily",
			schedule: { every: "day", repeats: true },
		});
		assert.equal(sched.scheduled, true);
		assert.equal(sched.os_scheduled, true);

		const pend = await pendingNotifications();
		assert.equal(pend.length, 1);
		assert.equal(await cancelNotifications(["sched-1"]), 1);
		assert.equal(await cancelAllNotifications(), 2);

		const act = await activeNotifications();
		assert.equal(act.length, 1);
		assert.equal(await removeActiveNotifications(["n-1"]), 1);
		assert.equal(await removeAllActiveNotifications(), 1);

		const ch = await createChannel({
			id: "messages",
			name: "Messages",
			importance: "high",
			vibration: true,
		});
		assert.equal(ch.id, "messages");
		assert.equal((await listChannels()).length, 1);
		assert.equal(await removeChannel("messages"), true);

		const types = await registerActionTypes([
			{
				id: "chat_reply",
				actions: [
					{
						id: "reply",
						title: "Reply",
						input: true,
						inputButtonTitle: "Send",
						inputPlaceholder: "Write a reply...",
					},
				],
			},
		]);
		assert.equal(types.length, 1);
		assert.equal(types[0].actions[0].input, true);

		let gotReply = null;
		const unsub = onNotificationReply((ev) => {
			gotReply = ev;
		});
		await mock.emit(
			"notification:reply",
			JSON.stringify({ id: "n-1", action: "reply", input_value: "On my way!" }),
		);
		unsub();
		assert.deepEqual(gotReply, { id: "n-1", action: "reply", input_value: "On my way!" });
		assert.equal(typeof notification.schedule, "function");
	} finally {
		uninstall();
	}
});
