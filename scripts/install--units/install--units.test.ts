import { expect, test } from "bun:test";

import { adaptUnit } from "./install--units";

// The mirrored baselines hardcode the reference host's service user ("ai") and render group GID (109).
// adaptUnit is the only place that adapts them, so the replacement rules are what these tests pin down:
// exactly those two values, nothing else in the unit changes.

const adaptation = { user: "bob", group: "bob", renderGid: "111" };

test("adaptUnit swaps the reference user and group for this host's", () => {
  const unit = "[Service]\nUser=ai\nGroup=ai\nSupplementaryGroups=render\n";
  expect(adaptUnit(unit, adaptation)).toBe("[Service]\nUser=bob\nGroup=bob\nSupplementaryGroups=render\n");
});

test("adaptUnit swaps the render GID in the docker group-add flag", () => {
  const unit = "ExecStart=/usr/bin/docker run --device /dev/dri --group-add=109 --shm-size=64g image\n";
  expect(adaptUnit(unit, adaptation)).toBe("ExecStart=/usr/bin/docker run --device /dev/dri --group-add=111 --shm-size=64g image\n");
});

test("adaptUnit replaces every occurrence, including inside ExecStartPre continuations", () => {
  const unit = "ExecStartPre=/bin/sh -c 'docker create --group-add=109 image'\nExecStart=docker run --group-add=109 image\n";
  const adapted = adaptUnit(unit, adaptation);
  expect(adapted).not.toContain("109");
  expect(adapted.match(/--group-add=111/g)).toHaveLength(2);
});

test("adaptUnit leaves a template that already carries this host's values alone", () => {
  const unit = "[Service]\nUser=bob\nGroup=bob\nExecStart=docker run --group-add=111 image\n";
  expect(adaptUnit(unit, adaptation)).toBe(unit);
});

test("adaptUnit with an unknown render GID changes only the user and group", () => {
  const unit = "[Service]\nUser=ai\nGroup=ai\nExecStart=docker run --group-add=109 image\n";
  expect(adaptUnit(unit, { user: "bob", group: "bob", renderGid: "" })).toBe("[Service]\nUser=bob\nGroup=bob\nExecStart=docker run --group-add=109 image\n");
});

test("adaptUnit never touches other root-adjacent directives", () => {
  const unit = "[Service]\nUser=ai\nRestart=on-failure\nTimeoutStartSec=0\nWorkingDirectory=/models/Strata\n[Install]\nWantedBy=multi-user.target\n";
  const adapted = adaptUnit(unit, adaptation);
  expect(adapted).toContain("Restart=on-failure");
  expect(adapted).toContain("TimeoutStartSec=0");
  expect(adapted).toContain("WorkingDirectory=/models/Strata");
  expect(adapted).toContain("WantedBy=multi-user.target");
});

test("adaptUnit is a no-op when the server user is the reference user", () => {
  const unit = "[Service]\nUser=ai\nGroup=ai\nExecStart=docker run --group-add=109 image\n";
  expect(adaptUnit(unit, { user: "ai", group: "ai", renderGid: "109" })).toBe(unit);
});