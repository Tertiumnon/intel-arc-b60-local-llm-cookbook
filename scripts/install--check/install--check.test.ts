import { expect, test } from "bun:test";

import { blockers, fitNotes, nextSteps, parseSurvey, type Survey } from "./install--check";
import type { Hardware } from "../model--switch/model--switch.hardware";

// The survey itself needs a live host; these tests cover the pure decisions it makes from survey data:
// parsing, the fit notes for different hardware, the blocker list and the next-step commands.

const hardware = (gpus: readonly { name: string; vramGb: number; vramSource?: "counter" | "bar" }[], systemRamGb: number): Hardware => ({
  gpus: gpus.map((gpu) => ({ ...gpu })),
  systemRamGb,
});

const fullSurvey = (): Survey => {
  const survey = parseSurvey(
    [
      "os=Ubuntu 26.04 LTS",
      "kernel=7.0.0-48-generic",
      "user=ai",
      "groups=ai render docker",
      "render_gid=109",
      "dri=card0 renderD128",
      "intel_gpu=yes",
      "ram_total_gb=30.2",
      "swap_total_gb=71.0",
      "docker=28.3.0",
      "docker_root=/models/containerd",
      "docker_root_free_gb=131",
      "sudo_n=yes",
      "sudoers=llama-model-switch",
      "sudoers_user=yes",
      "helper=present",
      "unit:llama-cpp.service=present",
      "image:ghcr.io/ggml-org/llama.cpp:server-intel=present",
      "image:intel/llm-scaler-omni:0.2.0-b2=present",
      "image:intel/llm-scaler-omni:0.1.0-b8=present",
      "image:urakozz/intel-arc-inference-server:1.9.1=present",
      "image:xenithium:beta=present",
      "image:openvino/model_server:2026.4.0-gpu=missing",
      "unit:strata.service=present",
      "unit:xenithium.service=present",
      "unit:xe-serve.service=present",
      "unit:arcis.service=present",
      "unit:comfyui.service=present",
      "unit:comfyui-3d.service=present",
      "unit:openvino-model-server.service=missing",
      "dir:/models/gguf=present",
      "models_mount=/models",
      "disk_free_gb=131",
    ].join("\n"),
  );
  return survey;
};

test("parseSurvey keeps values with spaces and splits on the first equals sign", () => {
  const survey = parseSurvey("os=Ubuntu 26.04 LTS\ngroups=ai render docker\nimage:ghcr.io/x:y=present\n");
  expect(survey.get("os")).toBe("Ubuntu 26.04 LTS");
  expect(survey.get("groups")).toBe("ai render docker");
  expect(survey.get("image:ghcr.io/x:y")).toBe("present");
});

test("a reference-class host has no blockers and no next steps", () => {
  const survey = fullSurvey();
  const hw = hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 22.7 }], 30.2);
  expect(blockers(survey, hw, null)).toEqual([]);
  expect(nextSteps(survey)).toEqual([]);
});

test("blockers name the missing GPU, driver and Docker", () => {
  const survey = parseSurvey("dri=\ndocker=\nintel_gpu=no\n");
  const found = blockers(survey, null, "no GPU found");
  expect(found).toContain("GPU detection failed: no GPU found");
  expect(found.some((entry) => entry.includes("No Intel GPU"))).toBe(true);
  expect(found.some((entry) => entry.includes("No /dev/dri"))).toBe(true);
  expect(found.some((entry) => entry.includes("Docker is not installed"))).toBe(true);
});

test("a non-Intel GPU is a blocker even when a GPU is detected", () => {
  const survey = fullSurvey();
  survey.set("intel_gpu", "no");
  const nvidia = hardware([{ name: "NVIDIA GeForce RTX 3090", vramGb: 24 }], 30.2);
  expect(blockers(survey, nvidia, null).some((entry) => entry.includes("No Intel GPU"))).toBe(true);
  expect(blockers(fullSurvey(), hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 22.7 }], 30.2), null)).toEqual([]);
});

test("fit notes scale with the detected card and RAM", () => {
  const b60 = fitNotes(hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 22.7 }], 30.2).gpus, 30.2, true);
  expect(b60.join("\n")).toContain("at least the ~23 GB");
  expect(b60.join("\n")).toContain("have the room the reference host has");

  const small = fitNotes(hardware([{ name: "Intel(R) Arc(TM) A310", vramGb: 8 }], 16).gpus, 16, true);
  expect(small.join("\n")).toContain("none of the 30B-class models");
  expect(small.join("\n")).toContain("tight for the expert-in-RAM strategies");

  const nvidia = fitNotes(hardware([{ name: "NVIDIA GeForce RTX 3090", vramGb: 24 }], 64).gpus, 64, false);
  expect(nvidia.join("\n")).toContain("run on Intel Arc");
});

test("fit notes flag a BAR-aperture VRAM figure as an upper bound", () => {
  const notes = fitNotes(hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 32, vramSource: "bar" }], 30.2).gpus, 30.2, true);
  expect(notes.join("\n")).toContain("over-reports physical VRAM");
  const counter = fitNotes(hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 22.7, vramSource: "counter" }], 30.2).gpus, 30.2, true);
  expect(counter.join("\n")).not.toContain("over-reports physical VRAM");
});

test("fit notes always carry the measurement disclaimer", () => {
  for (const notes of [
    fitNotes(hardware([{ name: "Intel(R) Arc(TM) Pro B60 Graphics", vramGb: 22.7 }], 30.2).gpus, 30.2, true),
    fitNotes(hardware([{ name: "Intel(R) Arc(TM) A310", vramGb: 8 }], 8).gpus, 8, true),
  ]) {
    expect(notes.at(-1)).toContain("not measurements on this hardware");
  }
});

test("next steps name the commands for a fresh host", () => {
  const survey = parseSurvey(
    [
      "user=bob",
      "sudo_n=yes",
      "sudoers_user=no",
      "helper=missing",
      "unit:llama-cpp.service=missing",
      "unit:strata.service=missing",
      "unit:xenithium.service=missing",
      "unit:xe-serve.service=missing",
      "unit:arcis.service=missing",
      "unit:comfyui.service=missing",
      "unit:comfyui-3d.service=missing",
      "unit:openvino-model-server.service=missing",
      "image:ghcr.io/ggml-org/llama.cpp:server-intel=missing",
      "image:intel/llm-scaler-omni:0.2.0-b2=missing",
      "image:intel/llm-scaler-omni:0.1.0-b8=missing",
      "image:urakozz/intel-arc-inference-server:1.9.1=missing",
      "image:xenithium:beta=missing",
      "image:openvino/model_server:2026.4.0-gpu=missing",
      "dir:/models/gguf=missing",
      "dir:/models/Strata=missing",
      "dir:/models/Xenithium=missing",
      "dir:/models/xe-serve=missing",
      "dir:/models/arcis=missing",
      "dir:/models/comfyui/models=missing",
      "dir:/models/comfyui/input=missing",
      "dir:/models/comfyui/output=missing",
      "dir:/models/comfyui/user=missing",
      "models_mount=/",
      "disk_free_gb=40",
      "swap_total_gb=0",
      "render_gid=109",
    ].join("\n"),
  );
  const steps = nextSteps(survey).join("\n");
  expect(steps).toContain("scp server/usr/local/sbin/llama-model-switch bob:/tmp/llama-model-switch");
  expect(steps).toContain("sudoers.d/llama-model-switch");
  expect(steps).toContain("install:units -- --apply");
  expect(steps).toContain("content/setup.md section 2");
  expect(steps).toContain("docker pull ghcr.io/ggml-org/llama.cpp:server-intel");
  expect(steps).toContain("sudo mkdir -p /models/gguf");
  expect(steps).toContain("no /models mount");
  expect(steps).toContain("only 40 GB are free");
  expect(steps).toContain("no swap found");
  // The archived OpenVINO image is not suggested while its unit is absent.
  expect(steps).not.toContain("docker pull openvino/model_server");
});

test("a host with passwordless sudo and every component needs nothing", () => {
  expect(nextSteps(fullSurvey())).toEqual([]);
});