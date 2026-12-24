import assert from "node:assert/strict";
import { test } from "node:test";
import { ChildWebview, webview } from "@vulpi-apps/api";
import { createMockBridge } from "@vulpi-apps/test";

test("Wave 5 Track 1 (#266-#269) JS wrappers invoke canonical V commands", async () => {
	let zoom = 1.0;
	const children = new Map();
	const cookies = [];
	const mock = createMockBridge({
		"webview.set_zoom": (raw) => {
			const p = JSON.parse(String(raw));
			zoom = p.factor;
			return JSON.stringify({ ok: true, factor: zoom });
		},
		"webview.get_zoom": () => JSON.stringify({ factor: zoom }),
		"webview.set_background_color": () => '{"ok":true}',
		"webview.set_user_agent": () => '{"ok":true}',
		"webview.add_init_script": () => '{"ok":true}',
		"webview.set_cookie": (raw) => {
			const p = JSON.parse(String(raw));
			cookies.push(p.cookie);
			return '{"ok":true}';
		},
		"webview.cookies": () => JSON.stringify(cookies),
		"webview.cookies_for_url": (raw) => {
			const p = JSON.parse(String(raw));
			return JSON.stringify(cookies.filter((c) => p.url.includes(c.domain)));
		},
		"webview.delete_cookie": (raw) => {
			const p = JSON.parse(String(raw));
			const idx = cookies.findIndex((c) => c.name === p.cookie.name && c.domain === p.cookie.domain);
			if (idx >= 0) cookies.splice(idx, 1);
			return '{"ok":true}';
		},
		"webview.clear_browsing_data": () => {
			cookies.length = 0;
			return '{"ok":true}';
		},
		"webview.set_download_handler": () => '{"ok":true}',
		"webview.respond_download": () => '{"ok":true}',
		"webview.set_new_window_handler": () => '{"ok":true}',
		"webview.respond_new_window": () => '{"ok":true}',
		"webview.create_child": (raw) => {
			const p = JSON.parse(String(raw));
			const summary = {
				label: p.label,
				host_window_id: p.host_window_id ?? 1,
				host_label: p.host_label ?? "main",
				url: p.url ?? "",
				bounds: p.bounds,
				auto_resize: p.auto_resize,
				visible: p.visible ?? true,
				focused: Boolean(p.focused),
			};
			children.set(p.label, summary);
			return JSON.stringify(summary);
		},
		"webview.list_children": () => JSON.stringify([...children.values()]),
		"webview.set_child_bounds": (raw) => {
			const p = JSON.parse(String(raw));
			const cur = children.get(p.label);
			if (cur) cur.bounds = p.bounds;
			return '{"ok":true}';
		},
		"webview.set_child_auto_resize": () => '{"ok":true}',
		"webview.focus_child": () => '{"ok":true}',
		"webview.set_child_visible": (raw) => {
			const p = JSON.parse(String(raw));
			const cur = children.get(p.label);
			if (cur) cur.visible = p.visible;
			return '{"ok":true}';
		},
		"webview.navigate_child": (raw) => {
			const p = JSON.parse(String(raw));
			const cur = children.get(p.label);
			if (cur) cur.url = p.url;
			return '{"ok":true}';
		},
		"webview.close_child": (raw) => {
			const p = JSON.parse(String(raw));
			children.delete(p.label);
			return '{"ok":true}';
		},
	});
	const uninstall = mock.install();
	try {
		// #266
		assert.equal(await webview.setZoom(1.75), 1.75);
		assert.equal(await webview.getZoom(), 1.75);
		await webview.setBackgroundColor("#123456ff");
		await webview.setUserAgent("VulpiJS/1.0");
		await webview.addInitScript("window.__boot = true;", { forAllFrames: false });

		// #267
		await webview.setCookie({
			name: "sid",
			value: "secret",
			domain: "example.com",
			httpOnly: true,
			secure: true,
		});
		const allCookies = await webview.cookies();
		assert.equal(allCookies.length, 1);
		assert.equal(allCookies[0].http_only, true);
		const urlCookies = await webview.cookiesForUrl("https://example.com/app");
		assert.equal(urlCookies.length, 1);
		await webview.deleteCookie({ name: "sid", domain: "example.com" });
		assert.equal((await webview.cookies()).length, 0);
		await webview.clearBrowsingData();

		// #268
		let gotDl = null;
		const unsubDl = webview.onDownloadRequested((ev) => {
			gotDl = ev;
		});
		await webview.setDownloadHandler(true, { timeoutMs: 3000 });
		await mock.emit("webview:download_requested", {
			request_id: "dl-1",
			window_id: 1,
			url: "https://example.com/report.pdf",
			suggested_filename: "report.pdf",
			source_origin: "vulpi://app",
			is_trusted_origin: true,
		});
		assert.equal(gotDl?.request_id, "dl-1");
		await webview.respondDownload({
			requestId: "dl-1",
			allow: true,
			destination: "/tmp/report.pdf",
		});
		unsubDl();

		let gotNw = null;
		const unsubNw = webview.onNewWindowRequested((ev) => {
			gotNw = ev;
		});
		await webview.setNewWindowHandler(true);
		await mock.emit("webview:new_window_requested", {
			request_id: "nw-1",
			window_id: 1,
			source_label: "main",
			url: "https://docs.example.com",
			source_origin: "vulpi://app",
			features: "",
		});
		assert.equal(gotNw?.request_id, "nw-1");
		await webview.respondNewWindow({
			requestId: "nw-1",
			action: "open_managed_window",
			label: "docs-popup",
			width: 900,
			height: 700,
		});
		unsubNw();

		// #269
		const child = await webview.createChild({
			label: "toolbar",
			url: "vulpi://app/toolbar",
			bounds: { x: 0, y: 0, width: 1024, height: 48 },
			autoResize: { pinLeft: true, pinTop: true, pinRight: true },
		});
		assert.ok(child instanceof ChildWebview);
		assert.equal((await webview.listChildren()).length, 1);
		await child.setBounds({ x: 0, y: 0, width: 1280, height: 48 });
		await child.setAutoResize({ proportional: true });
		await child.focus();
		await child.setVisible(false);
		await child.navigate("vulpi://app/toolbar-v2");
		assert.equal(child.url, "vulpi://app/toolbar-v2");
		await child.close();
		assert.equal((await webview.listChildren()).length, 0);
	} finally {
		uninstall();
	}
});
