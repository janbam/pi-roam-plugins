// Notes as a person meets them: kept with Later, shown above the message box, minimized, offered once the agent is
// done, sent, and all of them in their tab.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { ANSWER, chatting, MAIN_BOX, SECOND } from "./chatting.ts";

const NEXT = "[data-later-strip] [data-first]";

let page: OpenedPage | undefined;

beforeEach(() => {
	page = undefined;
});

afterEach(async () => page?.close(context));

it("keeps messages for later and offers the first once the agent is done", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	await later("Write ADRs for the session table.");
	await later("Check the login flow on staging.");
	await reads(NEXT, "Write ADRs for the session table.");
	await reads("[data-later-strip]", "Check the login flow on staging.");
	assert.equal(await browser.evaluate<string>(`document.querySelector("${NEXT}").dataset.first`), "");
	assert.equal(await browser.evaluate<number>(`document.querySelectorAll("[data-transcript-user]").length`), 1);

	await browser.type(MAIN_BOX, "Expire them too.");
	await browser.click('button[aria-label="Send"]');
	await reads("[data-transcript-answer]", SECOND);
	await reads(NEXT, "Pi is done. You wanted this next:");
	await browser.screenshot(join(SHOTS, "notes-done.png"));

	await browser.click("[data-later-send]");
	await reads("[data-transcript-user]", "Write ADRs for the session table.");
	await reads(NEXT, "Check the login flow on staging.");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("keeps the original draft and preserves a same-length edit during the save", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	const saved = "First draft";
	const edited = "Other draft";
	await browser.type(MAIN_BOX, saved);

	// Hold the real save call so the replacement is made before the original draft is saved.
	const release = await holdDeskFrames(browser, saved);
	try {
		await browser.click("[data-later]");
		await browser.wait(`window.deskFramesHeld && document.querySelector('[data-later][aria-busy="true"]')`);
		await browser.evaluate(`(() => {
			const draft = document.querySelector(${JSON.stringify(MAIN_BOX)});
			draft.focus();
			window.getSelection().selectAllChildren(draft);
		})()`);
		await browser.call("Input.insertText", { text: edited });
		assert.equal(await draftText(browser), edited);
	} finally {
		await release();
	}

	await reads(NEXT, saved);
	await browser.wait(`document.querySelector('[data-later]:not([aria-busy="true"])')`);
	assert.equal(await draftText(browser), edited);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("stays minimized, says Not yet once, and edits the note before removing it", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	await later("Write ADRs for the session table.");
	await browser.click('[aria-label="Minimize"]');
	await reads("[data-later-line]", "Write ADRs for the session table.");
	await browser.wait(`document.querySelector('[data-later-line] [aria-label="1 message"]')`);

	await browser.type(MAIN_BOX, "Expire them too.");
	await browser.click('button[aria-label="Send"]');
	await reads("[data-later-line=up]", "Pi is done");
	await browser.screenshot(join(SHOTS, "notes-line.png"));
	await browser.click("[data-later-line]");
	await press("Not yet", NEXT);
	await browser.wait(`document.querySelector("${NEXT}").dataset.first === ""`);

	await browser.type(MAIN_BOX, "Existing draft");
	const release = await holdDeskFrames(browser, "");
	try {
		await press("Edit", NEXT);
		await browser.wait(`window.deskFramesHeld && document.querySelector('${NEXT} [aria-busy="true"]')`);
		assert.equal(await draftText(browser), "Existing draft\nWrite ADRs for the session table.");
		await reads(NEXT, "Write ADRs for the session table.");
	} finally {
		await release();
	}

	await browser.wait(`document.querySelector("[data-later-strip]") === null`);
	assert.equal(await draftText(browser), "Existing draft\nWrite ADRs for the session table.");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("shows all of them in a tab, with notes for the person alone", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	await later("Write ADRs for the session table.");
	await later("Check the login flow on staging.");
	await later("Update the deploy notes.");
	await browser.click("[data-later-all]");
	await reads("[data-notes]", "Update the deploy notes.");
	await browser.size({ ...DESKTOP, height: 420 });

	await browser.wait(
		`document.querySelector("[data-notes] form").getBoundingClientRect().bottom <= window.innerHeight`,
	);

	await browser.type("[data-write-note]", "Ask Rui who owns the staging database");
	await press("Add", "[data-notes]");
	await reads("[data-notes] [data-note=note]", "Ask Rui who owns the staging database");
	await reads("[data-later-strip] [data-note=note]", "Ask Rui who owns the staging database");
	await browser.size(DESKTOP);
	await browser.screenshot(join(SHOTS, "notes-tab.png"));

	await browser.click('[data-notes] [aria-label="More for Update the deploy notes."]');
	await press("Turn into a note for me", "body", "[role=menuitem]");
	await reads("[data-notes] [data-note=note]", "Update the deploy notes.");

	await browser.click('[data-notes] [aria-label="More for Check the login flow on staging."]');
	await press("Remove", "body", "[role=menuitem]");
	await reads("[data-later-all]", "All 3");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("moves a note to the Desk, where it becomes the one now and gets done", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	await later("Update the deploy notes.");
	await browser.click('[aria-label="More for Update the deploy notes."]');
	await press("Move to Todo", "body", "[role=menuitem]");
	await browser.wait(`document.querySelector("[data-later-strip]") === null`);
	await reads("[data-desk-row]", "1");

	await browser.click("[data-desk-row]");
	await reads("[data-todo]", "From Login sessions, in Shop");
	await browser.type("[data-desk-write]", "Renew the certificate");
	await browser.click('[data-desk] [aria-label="Add"]');
	await reads('[data-unsorted=""]', "Renew the certificate");
	await press("Todo", "[data-unsorted]");
	await reads("[data-todo]", "Renew the certificate");

	await browser.click('[aria-label="More for Update the deploy notes."]');
	await press("Make it Now", "body", "[role=menuitem]");
	await reads("[data-now]", "Update the deploy notes.");
	await browser.screenshot(join(SHOTS, "desk.png"));
	await browser.click('[data-now] [aria-label="Done: Update the deploy notes."]');
	await browser.wait(`document.querySelector("[data-now]") === null`);
	await browser.click("[data-desk] summary");
	await reads("[data-todo=done]", "Update the deploy notes.");
	await reads("[data-desk-row]", "1");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("starts a session with a todo that came from none", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(DESKTOP);
	await browser.click("[data-desk-row]");
	await browser.type("[data-desk-write]", "Renew the certificate");
	await browser.click('[data-desk] [aria-label="Add"]');
	await press("Todo", "[data-unsorted]");
	await browser.click('[aria-label="More for Renew the certificate"]');
	await press("Start a session with it", "body", "[role=menuitem]");
	await browser.click("[data-side-go]");
	await reads("[data-transcript-user]", "Renew the certificate");
	await browser.wait(`document.querySelector("[data-desk]") === null`);
	assert.deepEqual(server.errors, []);
});

it("keeps an answer of a side chat, on a phone", { skip: BROWSER_SKIP }, async () => {
	const { browser, server } = await at(PHONE);
	await later("Write ADRs for the session table.");
	await browser.click('[aria-label="Add a view"]');
	await press("Side chat", "[role=dialog]", "*");
	await browser.type('[data-side-chat] [contenteditable="true"]', "Why Postgres?");
	await browser.click('[data-side-chat] button[aria-label="Send"]');
	await browser.click("[data-side-keep]");
	await reads("[data-side-keep]", "Kept");
	await browser.screenshot(join(SHOTS, "notes-keep-phone.png"));
	await press("Chat", "body", "[role=tab], button");
	await reads("[data-later-strip] [data-note=note]", ANSWER);
	await browser.colorScheme("dark");
	await browser.screenshot(join(SHOTS, "notes-phone.png"));
	assert.deepEqual(server.errors, []);
});

/** Gate the real page link at the first matching outgoing frame, preserving frame order on release. */
async function holdDeskFrames(browser: OpenedPage["browser"], match: string): Promise<() => Promise<void>> {
	await browser.evaluate(`(() => {
		const send = WebSocket.prototype.send;
		const needle = ${JSON.stringify(match)};
		const held = [];
		window.deskFramesHeld = false;
		WebSocket.prototype.send = function (data) {
			if (this.url.endsWith("/chord") && (window.deskFramesHeld || needle === "" ||
				(typeof data === "string" ? data : new TextDecoder().decode(data)).includes(needle))) {
				window.deskFramesHeld = true;
				held.push([this, data]);
			} else {
				send.call(this, data);
			}
		};
		window.releaseDeskFrames = () => {
			WebSocket.prototype.send = send;
			for (const [socket, data] of held) send.call(socket, data);
		};
	})()`);

	return async () => browser.evaluate<void>("window.releaseDeskFrames()");
}

/** The current main draft as it appears to the person. */
async function draftText(browser: OpenedPage["browser"]): Promise<string> {
	return browser.evaluate<string>(`document.querySelector(${JSON.stringify(MAIN_BOX)}).innerText.trim()`);
}

async function at(viewport: Viewport): Promise<OpenedPage> {
	page = await chatting(viewport);

	return page;
}

function theBrowser(): OpenedPage["browser"] {
	assert.ok(page);

	return page.browser;
}

async function later(text: string): Promise<void> {
	await theBrowser().type(MAIN_BOX, text);
	await theBrowser().click("[data-later]");
	await reads("[data-later-strip]", "Later");
	await theBrowser().wait(`document.querySelector(${JSON.stringify(MAIN_BOX)}).innerText.trim() === ""`);
}

async function reads(selector: string, text: string): Promise<void> {
	await theBrowser().wait(
		`[...document.querySelectorAll(${JSON.stringify(selector)})].some((e) => e.innerText.includes(${JSON.stringify(text)}))`,
	);
}

async function press(label: string, within: string, element = "button"): Promise<void> {
	const found = `[...document.querySelectorAll(${JSON.stringify(within)})].flatMap((e) => [...e.querySelectorAll(${JSON.stringify(element)})]).findLast((e) => e.innerText?.trim() === ${JSON.stringify(label)})`;
	await theBrowser().wait(found);
	await theBrowser().evaluate(`${found}.click()`);
}
