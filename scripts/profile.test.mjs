import assert from "node:assert/strict";
import { test } from "node:test";
import { escape, languageShares, projectList, replaceSection, streaks, videoList, videosFromFeed, videosFromPage } from "./profile.mjs";

const days = (...counts) => counts.map((count, index) => ({ date: `2026-01-${String(index + 1).padStart(2, "0")}`, count }));

test("a day without contributions yet does not break the current streak", () => {
  const { current, longest, total } = streaks(days(1, 0, 2, 3, 0));
  assert.deepEqual(current, { length: 2, from: "2026-01-03", to: "2026-01-04" });
  assert.equal(longest.length, 2);
  assert.equal(total, 6);
});

test("two days without contributions end the streak", () => {
  assert.equal(streaks(days(1, 1, 1, 0, 0)).current.length, 0);
  assert.equal(streaks(days(1, 1, 1, 0, 0)).longest.length, 3);
});

test("handles accounts with no activity and with activity every day", () => {
  assert.equal(streaks([]).current.length, 0);
  assert.equal(streaks(days(0, 0)).longest.length, 0);
  assert.equal(streaks(days(1, 1, 1)).current.length, 3);
});

test("language shares add up across repositories", () => {
  const repository = (...edges) => ({ languages: { edges: edges.map(([name, size]) => ({ size, node: { name } })) } });
  const shares = languageShares([repository(["Rust", 30], ["CSS", 10]), repository(["Rust", 60])]);
  assert.deepEqual(shares, [{ name: "Rust", percent: 90 }, { name: "CSS", percent: 10 }]);
});

test("replaces only what is between the markers, and keeps it when there is nothing new", () => {
  const text = "a\n<!-- videos:start -->\nold\n<!-- videos:end -->\nb";
  assert.equal(replaceSection(text, "videos", "new $& text"), "a\n<!-- videos:start -->\nnew $& text\n<!-- videos:end -->\nb");
  assert.equal(replaceSection(text, "videos", ""), text);
  assert.throws(() => replaceSection("no markers", "videos", "new"));
});

test("titles cannot inject Markdown, HTML or SVG", () => {
  const list = videoList([{ id: "abcdefghijk", title: "a](https://evil.example) <img src=x> | b" }]);
  assert.ok(list.startsWith(String.raw`* [a\](https://evil.example) \<img src=x\> \| b](`));
  assert.equal(escape(`<a b="c">&`), "&#60;a b=&#34;c&#34;&#62;&#38;");
  assert.match(projectList([{ name: "x|y", url: "https://github.com/a/b", createdAt: "2026-01-02T00:00:00Z", primaryLanguage: null }]), /x\\\|y.*Jan 2, 2026/);
});

test("reads videos from the feed and from the channel page", () => {
  const feed = "<feed><title>Channel</title><entry><yt:videoId>abcdefghijk</yt:videoId><title>A &amp; B</title></entry></feed>";
  assert.deepEqual(videosFromFeed(feed), [{ id: "abcdefghijk", title: "A & B" }]);
  const data = { x: [{ lockupViewModel: { contentId: "abcdefghijk", metadata: { lockupMetadataViewModel: { title: { content: "Hi " } } } } }] };
  assert.deepEqual(videosFromPage(`<script>var ytInitialData = ${JSON.stringify(data)};</script>`), [{ id: "abcdefghijk", title: "Hi" }]);
  assert.deepEqual(videosFromPage("<html></html>"), []);
});
