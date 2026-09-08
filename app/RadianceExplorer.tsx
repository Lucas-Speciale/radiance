"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { notifyShowcaseReady, resetShowcaseReady, showcaseIsActive } from "@/lib/showcase";
import { normalizeAngle, shortestAngleDelta } from "@/lib/radiance";

type ViewMode = "globe" | "nebula";

interface City {
  id: number;
  name: string;
  country: string;
  lat: number;
  lon: number;
  population: number;
  areaKm2: number;
  builtUpAreaKm2: number;
  density: number;
  builtSharePct: number;
  meanRadiance: number;
  radiance: number;
  peakRadiance: number;
  litAreaKm2: number;
  background: number;
  capital: boolean;
  plausibility: number;
  brightness: number;
  lightPopulationBalance: number;
  rank: number;
}

interface HoveredCity {
  city: City;
  x: number;
  y: number;
}

interface FieldHandle {
  focusCity: (city: City) => void;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

interface ProjectedCity {
  city: City;
  x: number;
  y: number;
  visible: boolean;
  depth: number;
}

const TAU = Math.PI * 2;
const GLOBE_CAMERA = 3.4;
const FIELD_SCALE = 1.95;
const AMBIENT_RESUME_DELAY_MS = 6000;

const subscribeToUrlState = (onStoreChange: () => void) => {
  window.queueMicrotask(onStoreChange);
  window.addEventListener("popstate", onStoreChange);
  return () => window.removeEventListener("popstate", onStoreChange);
};
const readShowcaseState = () => {
  const parameters = new URLSearchParams(window.location.search);
  return parameters.get("showcase") === "1" || parameters.get("embed") === "1";
};
const readServerShowcaseState = () => false;

interface CameraState {
  yaw: number;
  pitch: number;
  zoom: number;
}

function hash(seed: number) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function globePoint(lat: number, lon: number): Point3 {
  const latitude = (lat * Math.PI) / 180;
  const longitude = (lon * Math.PI) / 180;
  const latitudeRadius = Math.cos(latitude);
  return {
    x: latitudeRadius * Math.sin(longitude),
    y: Math.sin(latitude),
    z: latitudeRadius * Math.cos(longitude),
  };
}

function cloudPoint(seed: number, brightness = 50): Point3 {
  const radius = Math.pow(hash(seed * 3.17 + 1.2), 0.48) * 2.52;
  const azimuth = hash(seed * 1.91 + 8.4) * TAU;
  const vertical = hash(seed * 4.73 + 2.1) * 2 - 1;
  const ring = Math.sqrt(Math.max(0, 1 - vertical * vertical));
  const phase = hash(seed * 8.41 + 4.7) * TAU;
  const brightPull = 1 - Math.min(brightness / 100, 1) * 0.13;
  const baseX = Math.cos(azimuth) * ring * radius * 1.12;
  const baseY = vertical * radius * 0.43;
  const baseZ = Math.sin(azimuth) * ring * radius * 0.76;
  return {
    x: (baseX + Math.sin(baseZ * 2.3 + phase) * 0.16) * brightPull,
    y: baseY + Math.sin(baseX * 1.7 - phase) * 0.11,
    z: (baseZ + Math.cos(baseY * 3.2 + phase) * 0.18) * brightPull,
  };
}

function cityNebulaPoint(city: City): Point3 {
  const lightPopulation = city.lightPopulationBalance / 100;
  const density = Math.max(0, Math.min(1, (Math.log10(Math.max(city.density, 1)) - 2.85) / 1.45));
  const population = Math.max(0, Math.min(1, (Math.log10(Math.max(city.population, 1)) - 4.7) / 2.9));
  const balanceBand = lightPopulation < 0.34 ? 0 : lightPopulation > 0.66 ? 2 : 1;
  const densityBand = density > 0.54 ? 1 : 0;
  const centers: Point3[] = [
    { x: -1.55, y: -0.42, z: -0.3 },
    { x: -1.03, y: 0.72, z: 0.14 },
    { x: -0.28, y: -0.9, z: 0.34 },
    { x: 0.34, y: 0.63, z: -0.34 },
    { x: 1.28, y: -0.34, z: 0.04 },
    { x: 1.58, y: 0.7, z: 0.28 },
  ];
  const center = centers[balanceBand * 2 + densityBand];
  const organic = cloudPoint(city.id * 19.17, city.brightness);
  const wander = Math.pow(hash(city.id * 11.41 + 2.7), 9) * 0.9;
  const x = center.x + organic.x * (0.36 + wander) + organic.z * 0.08;
  const y = center.y + organic.y * (0.62 + wander * 0.38) + organic.x * 0.045;
  const z = center.z + organic.z * 0.62 + (population - 0.5) * 0.78;
  return {
    x: Math.max(-3.2, Math.min(3.2, x)),
    y: Math.max(-1.92, Math.min(1.92, y)),
    z: Math.max(-1.45, Math.min(1.45, z)),
  };
}

function buildCityCoordinates(cities: City[]) {
  const entries = cities.map((city) => ({
    city,
    globe: globePoint(city.lat, city.lon),
    cloud: cityNebulaPoint(city),
  }));
  const placed: Point3[] = [];
  entries.slice(0, 520).forEach((entry, index) => {
    const origin = { ...entry.cloud };
    for (let pass = 0; pass < 7; pass += 1) {
      placed.forEach((other, otherIndex) => {
        let dx = entry.cloud.x - other.x;
        let dy = entry.cloud.y - other.y;
        let distance = Math.hypot(dx, dy);
        const minimum = 0.075 + Math.pow(entry.city.brightness / 100, 2) * 0.055;
        if (distance >= minimum) return;
        if (distance < 0.0001) {
          const angle = hash(entry.city.id * 1.73 + otherIndex) * TAU;
          dx = Math.cos(angle) * 0.001;
          dy = Math.sin(angle) * 0.001;
          distance = 0.001;
        }
        const push = (minimum - distance) * 0.56;
        entry.cloud.x += dx / distance * push;
        entry.cloud.y += dy / distance * push;
      });
      entry.cloud.x = Math.max(origin.x - 0.2, Math.min(origin.x + 0.2, entry.cloud.x));
      entry.cloud.y = Math.max(origin.y - 0.2, Math.min(origin.y + 0.2, entry.cloud.y));
    }
    placed[index] = entry.cloud;
  });
  const visualCenter = entries.reduce((accumulator, entry) => {
    const weight = 0.08 + Math.pow(entry.city.brightness / 100, 2.35);
    accumulator.x += entry.cloud.x * weight;
    accumulator.y += entry.cloud.y * weight;
    accumulator.z += entry.cloud.z * weight;
    accumulator.weight += weight;
    return accumulator;
  }, { x: 0, y: 0, z: 0, weight: 0 });
  entries.forEach((entry) => {
    entry.cloud.x -= visualCenter.x / visualCenter.weight;
    entry.cloud.y -= visualCenter.y / visualCenter.weight;
    entry.cloud.z -= visualCenter.z / visualCenter.weight;
  });
  return entries;
}

function pointColor(value: number): [number, number, number] {
  const stops = [
    { at: 0, color: [0.018, 0.035, 0.042] },
    { at: 0.28, color: [0.08, 0.16, 0.18] },
    { at: 0.56, color: [0.28, 0.32, 0.31] },
    { at: 0.78, color: [0.68, 0.51, 0.33] },
    { at: 0.92, color: [0.96, 0.74, 0.46] },
    { at: 1, color: [1, 0.97, 0.87] },
  ];
  const tone = Math.pow(Math.max(0, Math.min(1, value)), 1.05);
  const upperIndex = stops.findIndex((stop) => tone <= stop.at);
  if (upperIndex <= 0) return stops[0].color as [number, number, number];
  const lower = stops[upperIndex - 1];
  const upper = stops[upperIndex];
  const amount = (tone - lower.at) / (upper.at - lower.at);
  return lower.color.map((channel, index) => channel + (upper.color[index] - channel) * amount) as [number, number, number];
}

function mixRgb(from: [number, number, number], to: [number, number, number], amount: number): [number, number, number] {
  return from.map((channel, index) => Math.round(channel + (to[index] - channel) * amount)) as [number, number, number];
}

function balanceColor(value: number): [number, number, number] {
  const cool: [number, number, number] = [52, 148, 211];
  const neutral: [number, number, number] = [232, 231, 213];
  const warm: [number, number, number] = [255, 151, 61];
  const normalized = Math.max(0, Math.min(100, value));
  return normalized <= 50
    ? mixRgb(cool, neutral, normalized / 50)
    : mixRgb(neutral, warm, (normalized - 50) / 50);
}

function balanceLabel(value: number) {
  if (value < 36) return "population-heavy signal";
  if (value > 64) return "radiance-heavy signal";
  return "balanced light / population";
}

function rotatePoint(point: Point3, yaw: number, pitch: number): Point3 {
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const x = cosYaw * point.x + sinYaw * point.z;
  const yawZ = -sinYaw * point.x + cosYaw * point.z;
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  return {
    x,
    y: cosPitch * point.y - sinPitch * yawZ,
    z: sinPitch * point.y + cosPitch * yawZ,
  };
}

function mixPoint(from: Point3, to: Point3, amount: number): Point3 {
  return {
    x: from.x + (to.x - from.x) * amount,
    y: from.y + (to.y - from.y) * amount,
    z: from.z + (to.z - from.z) * amount,
  };
}

function projectPoint(
  point: Point3,
  width: number,
  height: number,
  yaw: number,
  pitch: number,
  zoom: number,
) {
  const rotated = rotatePoint(point, yaw, pitch);
  const depth = GLOBE_CAMERA - rotated.z * 0.78;
  const scale = (zoom * FIELD_SCALE) / depth;
  return {
    x: width / 2 + rotated.x * scale * height / 2,
    y: height / 2 - rotated.y * scale * height / 2,
    z: rotated.z,
    depth,
  };
}

function createShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create a light-field shader.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "The light-field shader could not compile.");
  }
  return shader;
}

function createPointProgram(gl: WebGLRenderingContext) {
  const vertex = createShader(
    gl,
    gl.VERTEX_SHADER,
    `
      attribute vec3 aGlobe;
      attribute vec3 aCloud;
      attribute vec3 aColor;
      attribute float aLight;
      uniform vec2 uResolution;
      uniform float uMorph;
      uniform float uYaw;
      uniform float uPitch;
      uniform float uZoom;
      uniform float uPixelRatio;
      uniform float uTime;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vLight;

      vec3 rotateY(vec3 p, float angle) {
        float c = cos(angle);
        float s = sin(angle);
        return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
      }

      vec3 rotateX(vec3 p, float angle) {
        float c = cos(angle);
        float s = sin(angle);
        return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
      }

      void main() {
        float easedMorph = uMorph * uMorph * uMorph * (uMorph * (uMorph * 6.0 - 15.0) + 10.0);
        vec3 cloud = aCloud;
        cloud.y += sin(uTime * 0.22 + aCloud.x * 1.7 + aCloud.z) * 0.014 * easedMorph;
        vec3 position = mix(aGlobe, cloud, easedMorph);
        float horizontalFit = min(1.0, (uResolution.x / uResolution.y) / 1.35);
        position.x *= mix(1.0, horizontalFit, easedMorph);
        position = rotateY(position, uYaw);
        position = rotateX(position, uPitch);
        float depth = 3.4 - position.z * 0.78;
        float scale = uZoom * 1.95 / depth;
        vec2 clip = vec2(position.x * (uResolution.y / uResolution.x), position.y) * scale;
        gl_Position = vec4(clip, 0.0, 1.0);
        float pointScale = mix(1.0, 0.82, easedMorph);
        gl_PointSize = clamp((0.65 + aLight * 4.8) * pointScale * uPixelRatio * (2.25 / depth), 0.65, 11.0);
        float globeFacing = smoothstep(-0.08, 0.12, position.z);
        vAlpha = mix(globeFacing * 0.13, 0.025 + aLight * 0.065, easedMorph);
        vColor = mix(aColor, aColor * 0.34 + vec3(0.025, 0.035, 0.045), easedMorph);
        vLight = aLight;
      }
    `,
  );
  const fragment = createShader(
    gl,
    gl.FRAGMENT_SHADER,
    `
      precision mediump float;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vLight;
      void main() {
        float distanceFromCenter = length(gl_PointCoord - vec2(0.5)) * 2.0;
        if (distanceFromCenter > 1.0) discard;
        float glow = pow(max(0.0, 1.0 - distanceFromCenter), 1.55);
        float core = smoothstep(0.42, 0.0, distanceFromCenter);
        vec3 color = vColor * (0.76 + core * 0.7 + vLight * 0.28);
        gl_FragColor = vec4(color, glow * vAlpha * (0.34 + vLight * 0.72));
      }
    `,
  );
  const program = gl.createProgram();
  if (!program) throw new Error("Could not create the light-field program.");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "The light-field program could not link.");
  }
  return program;
}

function createSurfaceProgram(gl: WebGLRenderingContext) {
  const vertex = createShader(
    gl,
    gl.VERTEX_SHADER,
    `
      attribute vec3 aPosition;
      attribute vec2 aUv;
      uniform vec2 uResolution;
      uniform float uMorph;
      uniform float uYaw;
      uniform float uPitch;
      uniform float uZoom;
      varying vec2 vUv;
      varying float vFacing;
      varying float vSurfaceAlpha;

      vec3 rotateY(vec3 p, float angle) {
        float c = cos(angle);
        float s = sin(angle);
        return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
      }

      vec3 rotateX(vec3 p, float angle) {
        float c = cos(angle);
        float s = sin(angle);
        return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
      }

      void main() {
        float easedMorph = uMorph * uMorph * uMorph * (uMorph * (uMorph * 6.0 - 15.0) + 10.0);
        vec3 position = rotateX(rotateY(aPosition, uYaw), uPitch);
        float depth = 3.4 - position.z * 0.78;
        float scale = uZoom * 1.95 / depth;
        vec2 clip = vec2(position.x * (uResolution.y / uResolution.x), position.y) * scale;
        gl_Position = vec4(clip, 0.0, 1.0);
        vUv = aUv;
        vFacing = position.z;
        vSurfaceAlpha = 1.0 - smoothstep(0.015, 0.28, easedMorph);
      }
    `,
  );
  const fragment = createShader(
    gl,
    gl.FRAGMENT_SHADER,
    `
      precision mediump float;
      uniform sampler2D uLights;
      uniform vec2 uTexel;
      varying vec2 vUv;
      varying float vFacing;
      varying float vSurfaceAlpha;

      void main() {
        if (vFacing < -0.015 || vSurfaceAlpha < 0.005) discard;
        vec3 core = texture2D(uLights, vUv).rgb;
        vec3 bloom = vec3(0.0);
        bloom += texture2D(uLights, vUv + vec2(uTexel.x * 2.0, 0.0)).rgb;
        bloom += texture2D(uLights, vUv - vec2(uTexel.x * 2.0, 0.0)).rgb;
        bloom += texture2D(uLights, vUv + vec2(0.0, uTexel.y * 2.0)).rgb;
        bloom += texture2D(uLights, vUv - vec2(0.0, uTexel.y * 2.0)).rgb;
        bloom += texture2D(uLights, vUv + uTexel * 4.0).rgb;
        bloom += texture2D(uLights, vUv - uTexel * 4.0).rgb;
        bloom *= 0.145;
        float coreSignal = max(core.r, max(core.g, core.b));
        float bloomSignal = max(bloom.r, max(bloom.g, bloom.b));
        float signal = coreSignal + bloomSignal * 0.7;
        float latitude = abs(vUv.y - 0.5) * 2.0;
        float polarMask = 1.0 - smoothstep(0.62, 0.82, latitude);
        float edge = smoothstep(-0.01, 0.16, vFacing);
        float radianceAlpha = smoothstep(0.004, 0.075, signal) * edge * polarMask * vSurfaceAlpha;
        float facing = clamp(vFacing, 0.0, 1.0);
        float rim = pow(1.0 - facing, 2.35) * edge;
        float silhouetteAlpha = edge * vSurfaceAlpha * (0.16 + rim * 0.22);
        if (radianceAlpha + silhouetteAlpha < 0.004) discard;
        // Lift existing midtones while retaining the texture's relative colour and fine cores.
        vec3 radianceColor = pow(core, vec3(0.78)) * 1.42 + bloom * vec3(1.12, 1.02, 0.90) * 0.86;
        vec3 wideGlow = (texture2D(uLights, vUv + uTexel * 9.0).rgb
          + texture2D(uLights, vUv - uTexel * 9.0).rgb
          + texture2D(uLights, vUv + vec2(uTexel.x, -uTexel.y) * 9.0).rgb
          + texture2D(uLights, vUv - vec2(uTexel.x, -uTexel.y) * 9.0).rgb) * 0.25;
        radianceColor += wideGlow * vec3(0.50, 0.43, 0.32);
        vec3 surfaceColor = vec3(0.026, 0.037, 0.052) + rim * vec3(0.06, 0.11, 0.16);
        gl_FragColor = vec4(radianceColor * radianceAlpha + surfaceColor * silhouetteAlpha, 1.0);
      }
    `,
  );
  const program = gl.createProgram();
  if (!program) throw new Error("Could not create the radiance-surface program.");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || "The radiance surface could not link.");
  }
  return program;
}

function buildSphereMesh(latitudeSteps = 128, longitudeSteps = 256) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let latitudeIndex = 0; latitudeIndex <= latitudeSteps; latitudeIndex += 1) {
    const v = latitudeIndex / latitudeSteps;
    const latitude = Math.PI / 2 - v * Math.PI;
    const latitudeRadius = Math.cos(latitude);
    for (let longitudeIndex = 0; longitudeIndex <= longitudeSteps; longitudeIndex += 1) {
      const u = longitudeIndex / longitudeSteps;
      const longitude = -Math.PI + u * TAU;
      positions.push(
        latitudeRadius * Math.sin(longitude),
        Math.sin(latitude),
        latitudeRadius * Math.cos(longitude),
      );
      uvs.push(u, v);
    }
  }
  const row = longitudeSteps + 1;
  for (let latitudeIndex = 0; latitudeIndex < latitudeSteps; latitudeIndex += 1) {
    for (let longitudeIndex = 0; longitudeIndex < longitudeSteps; longitudeIndex += 1) {
      const topLeft = latitudeIndex * row + longitudeIndex;
      const bottomLeft = (latitudeIndex + 1) * row + longitudeIndex;
      indices.push(topLeft, bottomLeft, topLeft + 1, topLeft + 1, bottomLeft, bottomLeft + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function buildLightPoints(image: HTMLImageElement) {
  const width = 2048;
  const height = 1024;
  const sampleCanvas = document.createElement("canvas");
  sampleCanvas.width = width;
  sampleCanvas.height = height;
  const context = sampleCanvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The light texture could not be sampled.");
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const globe: number[] = [];
  const cloud: number[] = [];
  const color: number[] = [];
  const light: number[] = [];

  for (let y = 0; y < height; y += 1) {
    const latitude = 90 - (y / (height - 1)) * 180;
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const red = pixels[offset] / 255;
      const green = pixels[offset + 1] / 255;
      const blue = pixels[offset + 2] / 255;
      const luminance = Math.max(red, green * 1.2, blue * 0.86);
      if (luminance < 0.025) continue;
      const seed = y * width + x;
      const latitudeWeight = Math.abs(latitude) > 62 ? 0.28 : 1;
      const keepChance = Math.min(0.92, 0.035 + Math.pow(luminance, 1.35) * 1.12) * latitudeWeight;
      if (hash(seed * 0.73 + 14.2) > keepChance) continue;
      const longitude = (x / (width - 1)) * 360 - 180;
      const sphere = globePoint(latitude, longitude);
      const nebula = cloudPoint(seed, luminance * 100);
      globe.push(sphere.x, sphere.y, sphere.z);
      cloud.push(nebula.x, nebula.y, nebula.z);
      color.push(...pointColor(luminance));
      light.push(Math.min(1, luminance));
    }
  }
  return {
    count: light.length,
    globe: new Float32Array(globe),
    cloud: new Float32Array(cloud),
    color: new Float32Array(color),
    light: new Float32Array(light),
  };
}

const RadianceField = forwardRef<FieldHandle, {
  cities: City[];
  mode: ViewMode;
  motion: boolean;
  reducedMotion: boolean;
  showcase: boolean;
  selected: City[];
  relatedCities: City[];
  onHover: (city: HoveredCity | null) => void;
  onSelect: (city: City) => void;
  onReady: (pointCount: number) => void;
}>(({ cities, mode, motion, reducedMotion, showcase, selected, relatedCities, onHover, onSelect, onReady }, ref) => {
  const fieldCanvasRef = useRef<HTMLCanvasElement>(null);
  const cityCanvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef(0);
  const cityPositionsRef = useRef<ProjectedCity[]>([]);
  const dragRef = useRef({ active: false, x: 0, y: 0, moved: 0 });
  const motionRef = useRef(motion);
  const reducedMotionRef = useRef(reducedMotion);
  const showcaseRef = useRef(showcase);
  const selectedRef = useRef(selected);
  const relatedCitiesRef = useRef(relatedCities);
  const viewRef = useRef({ yaw: -0.36, pitch: 0.18, zoom: 1.18, morph: mode === "nebula" ? 1 : 0, target: mode === "nebula" ? 1 : 0, lastInput: 0 });
  const previousModeRef = useRef(mode);
  const earthCameraRef = useRef<CameraState>({ yaw: -0.36, pitch: 0.18, zoom: 1.18 });
  const constellationCameraRef = useRef<CameraState>({ yaw: -0.08, pitch: 0.04, zoom: 0.92 });
  const cameraTargetRef = useRef<CameraState | null>(null);

  useLayoutEffect(() => {
    if (previousModeRef.current === mode) return;
    const view = viewRef.current;
    view.yaw = normalizeAngle(view.yaw);
    view.target = mode === "nebula" ? 1 : 0;
    if (showcase && mode === "nebula") {
      Object.assign(view, constellationCameraRef.current, {
        yaw: view.yaw,
        morph: 1,
        target: 1,
        lastInput: performance.now(),
      });
      cameraTargetRef.current = null;
      previousModeRef.current = mode;
      return;
    }
    if (mode === "nebula") {
      earthCameraRef.current = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom };
      cameraTargetRef.current = { ...constellationCameraRef.current, yaw: view.yaw };
    } else {
      constellationCameraRef.current = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom };
      cameraTargetRef.current = { ...earthCameraRef.current, yaw: view.yaw };
    }
    if (reducedMotionRef.current && cameraTargetRef.current) {
      Object.assign(view, cameraTargetRef.current);
      view.morph = view.target;
      cameraTargetRef.current = null;
    }
    view.lastInput = performance.now();
    previousModeRef.current = mode;
  }, [mode, showcase]);

  useEffect(() => {
    motionRef.current = motion;
  }, [motion]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    if (!reducedMotion) return;
    const view = viewRef.current;
    view.morph = view.target;
    if (cameraTargetRef.current) Object.assign(view, cameraTargetRef.current);
    cameraTargetRef.current = null;
  }, [reducedMotion]);

  useEffect(() => {
    showcaseRef.current = showcase;
  }, [showcase]);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    relatedCitiesRef.current = relatedCities;
  }, [relatedCities]);

  useImperativeHandle(ref, () => ({
    focusCity(city) {
      const view = viewRef.current;
      if (view.target > 0.5) {
        cameraTargetRef.current = { yaw: -0.08, pitch: 0.04, zoom: 0.94 };
      } else {
        cameraTargetRef.current = { yaw: (-city.lon * Math.PI) / 180, pitch: (city.lat * Math.PI) / 180, zoom: 1.38 };
      }
      if (reducedMotionRef.current) {
        Object.assign(view, cameraTargetRef.current);
        cameraTargetRef.current = null;
      }
      view.lastInput = performance.now();
    },
  }), []);

  useEffect(() => {
    const fieldCanvas = fieldCanvasRef.current;
    const cityCanvas = cityCanvasRef.current;
    if (!fieldCanvas || !cityCanvas) return;
    const gl = fieldCanvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      powerPreference: "high-performance",
    });
    const cityContext = cityCanvas.getContext("2d");
    if (!gl || !cityContext) return;
    let disposed = false;
    resetShowcaseReady();
    let portfolioReady = false;
    let pointData: ReturnType<typeof buildLightPoints> | null = null;
    let lightsTexture: WebGLTexture | null = null;
    const pointProgram = createPointProgram(gl);
    const surfaceProgram = createSurfaceProgram(gl);
    const pointAttributes = {
      globe: gl.getAttribLocation(pointProgram, "aGlobe"),
      cloud: gl.getAttribLocation(pointProgram, "aCloud"),
      color: gl.getAttribLocation(pointProgram, "aColor"),
      light: gl.getAttribLocation(pointProgram, "aLight"),
    };
    const pointUniforms = {
      resolution: gl.getUniformLocation(pointProgram, "uResolution"),
      morph: gl.getUniformLocation(pointProgram, "uMorph"),
      yaw: gl.getUniformLocation(pointProgram, "uYaw"),
      pitch: gl.getUniformLocation(pointProgram, "uPitch"),
      zoom: gl.getUniformLocation(pointProgram, "uZoom"),
      pixelRatio: gl.getUniformLocation(pointProgram, "uPixelRatio"),
      time: gl.getUniformLocation(pointProgram, "uTime"),
    };
    const surfaceAttributes = {
      position: gl.getAttribLocation(surfaceProgram, "aPosition"),
      uv: gl.getAttribLocation(surfaceProgram, "aUv"),
    };
    const surfaceUniforms = {
      resolution: gl.getUniformLocation(surfaceProgram, "uResolution"),
      morph: gl.getUniformLocation(surfaceProgram, "uMorph"),
      yaw: gl.getUniformLocation(surfaceProgram, "uYaw"),
      pitch: gl.getUniformLocation(surfaceProgram, "uPitch"),
      zoom: gl.getUniformLocation(surfaceProgram, "uZoom"),
      lights: gl.getUniformLocation(surfaceProgram, "uLights"),
      texel: gl.getUniformLocation(surfaceProgram, "uTexel"),
    };
    const buffers: WebGLBuffer[] = [];
    const createBuffer = (target: number, values: BufferSource) => {
      const buffer = gl.createBuffer();
      if (!buffer) throw new Error("A light-field buffer could not be created.");
      buffers.push(buffer);
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, values, gl.STATIC_DRAW);
      return buffer;
    };
    const bindAttribute = (location: number, buffer: WebGLBuffer, size: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    };

    const sphere = buildSphereMesh(160, 320);
    const sphereBuffers = {
      position: createBuffer(gl.ARRAY_BUFFER, sphere.positions),
      uv: createBuffer(gl.ARRAY_BUFFER, sphere.uvs),
      index: createBuffer(gl.ELEMENT_ARRAY_BUFFER, sphere.indices),
    };
    let pointBuffers: { globe: WebGLBuffer; cloud: WebGLBuffer; color: WebGLBuffer; light: WebGLBuffer } | null = null;
    let textureWidth = 4096;
    let textureHeight = 2048;
    const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic") as {
      TEXTURE_MAX_ANISOTROPY_EXT: number;
      MAX_TEXTURE_MAX_ANISOTROPY_EXT: number;
    } | null;
    const uploadTexture = (source: HTMLImageElement) => {
      if (!lightsTexture) return;
      textureWidth = source.naturalWidth;
      textureHeight = source.naturalHeight;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, lightsTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (anisotropy) {
        const maximum = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
        gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maximum));
      }
      gl.generateMipmap(gl.TEXTURE_2D);
    };

    const image = new Image();
    image.src = "/data/radiance/lights-2025-4096x2048.png";
    image.onload = () => {
      if (disposed) return;
      pointData = buildLightPoints(image);
      pointBuffers = {
        globe: createBuffer(gl.ARRAY_BUFFER, pointData.globe),
        cloud: createBuffer(gl.ARRAY_BUFFER, pointData.cloud),
        color: createBuffer(gl.ARRAY_BUFFER, pointData.color),
        light: createBuffer(gl.ARRAY_BUFFER, pointData.light),
      };
      lightsTexture = gl.createTexture();
      uploadTexture(image);
      if (gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 8192) {
        const highResolutionImage = new Image();
        highResolutionImage.src = "/data/radiance/lights-2025-8192x4096.png";
        highResolutionImage.onload = () => {
          if (!disposed) uploadTexture(highResolutionImage);
        };
      }
      onReady(pointData.count);
    };

    const cityCoordinates = buildCityCoordinates(cities);

    const resize = () => {
      const bounds = fieldCanvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(bounds.width * ratio));
      const height = Math.max(1, Math.round(bounds.height * ratio));
      if (fieldCanvas.width !== width || fieldCanvas.height !== height) {
        fieldCanvas.width = width;
        fieldCanvas.height = height;
        cityCanvas.width = width;
        cityCanvas.height = height;
      }
    };

    const drawCities = (width: number, height: number, view: typeof viewRef.current, now: number) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = width / ratio;
      const cssHeight = height / ratio;
      cityContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      cityContext.clearRect(0, 0, cssWidth, cssHeight);
      const easedMorph = view.morph * view.morph * view.morph * (view.morph * (view.morph * 6 - 15) + 10);
      const selectedIds = new Set(selectedRef.current.map((city) => city.id));
      const relatedIds = new Set(relatedCitiesRef.current.map((city) => city.id));
      const transitioning = view.morph > 0.005 && view.morph < 0.995;
      const horizontalFit = Math.min(1, (cssWidth / cssHeight) / 1.35);
      const projected = cityCoordinates.map((entry) => {
        const mixed = mixPoint(entry.globe, entry.cloud, easedMorph);
        mixed.x *= 1 + (horizontalFit - 1) * easedMorph;
        if (easedMorph > 0) mixed.y += Math.sin(now * 0.00022 + entry.cloud.x * 1.7 + entry.cloud.z) * 0.014 * easedMorph;
        const position = projectPoint(mixed, cssWidth, cssHeight, view.yaw, view.pitch, view.zoom);
        const visible = (transitioning && selectedIds.has(entry.city.id)) || easedMorph > 0.42 || position.z > -0.04;
        return { city: entry.city, x: position.x, y: position.y, visible, depth: position.depth };
      });
      cityPositionsRef.current = projected;

      if (easedMorph > 0.58 && selectedRef.current[0] && relatedIds.size) {
        const anchor = projected.find((entry) => entry.city.id === selectedRef.current[0].id);
        if (anchor?.visible) {
          cityContext.globalCompositeOperation = "source-over";
          cityContext.setLineDash([2, 5]);
          projected.filter((entry) => relatedIds.has(entry.city.id) && entry.visible).forEach((entry) => {
            const color = balanceColor(entry.city.lightPopulationBalance);
            const gradient = cityContext.createLinearGradient(anchor.x, anchor.y, entry.x, entry.y);
            gradient.addColorStop(0, "rgba(239, 236, 218, .3)");
            gradient.addColorStop(1, `rgba(${color[0]}, ${color[1]}, ${color[2]}, .22)`);
            cityContext.beginPath();
            cityContext.moveTo(anchor.x, anchor.y);
            cityContext.lineTo(entry.x, entry.y);
            cityContext.strokeStyle = gradient;
            cityContext.lineWidth = 0.7;
            cityContext.stroke();
          });
          cityContext.setLineDash([]);
        }
      }

      cityContext.globalCompositeOperation = "lighter";
      projected.forEach((entry, index) => {
        const position = entry;
        if (!entry.visible || position.x < -24 || position.x > cssWidth + 24 || position.y < -24 || position.y > cssHeight + 24) return;
        const selectedCity = selectedIds.has(entry.city.id);
        const bright = entry.city.brightness / 100;
        const sizeSignal = Math.pow(bright, 3);
        const radianceColor = bright > 0.92
          ? [255, 239, 196]
          : bright > 0.8
            ? [238, 178, 105]
            : bright > 0.65
              ? [154, 132, 101]
              : [76, 101, 104];
        const relationalColor = balanceColor(entry.city.lightPopulationBalance);
        const markerColor = radianceColor.map((channel, channelIndex) => Math.round(
          channel + (relationalColor[channelIndex] - channel) * easedMorph,
        ));
        const major = entry.city.rank <= 260;
        const medium = entry.city.rank <= 3000;
        const depthCue = Math.max(0, Math.min(1, (4.25 - position.depth) / 1.65));
        const depthScale = 0.48 + depthCue * 0.92;
        const nebulaRadius = (major
          ? 1.1 + Math.pow(bright, 2.2) * 4.9
          : medium
            ? 0.62 + Math.pow(bright, 2.45) * 2.55
            : 0.3 + sizeSignal * 0.9) * depthScale;
        const earthRadius = 0.34 + bright * 0.45;
        const pulse = selectedCity ? 1 + Math.sin(now * 0.004 + index) * 0.12 : 1;
        const radius = (selectedCity
          ? 3.8 + sizeSignal * 3.2
          : earthRadius + (nebulaRadius - earthRadius) * easedMorph) * pulse;
        if (selectedCity || major || (medium && easedMorph < 0.78)) {
          const bloomScale = selectedCity ? 3.4 : major ? 3.1 : 1.8;
          const bloomAlpha = selectedCity
            ? 0.14
            : easedMorph * (major ? 0.045 + bright * 0.12 : 0.018) * (0.45 + depthCue * 0.55);
          const bloomRadius = Math.max(radius + 0.5, radius * bloomScale);
          const bloomGradient = cityContext.createRadialGradient(position.x, position.y, Math.max(0.1, radius * 0.12), position.x, position.y, bloomRadius);
          bloomGradient.addColorStop(0, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${Math.min(0.28, bloomAlpha * 1.35)})`);
          bloomGradient.addColorStop(0.24, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${bloomAlpha})`);
          bloomGradient.addColorStop(0.58, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${bloomAlpha * 0.24})`);
          bloomGradient.addColorStop(1, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, 0)`);
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, bloomRadius, 0, TAU);
          cityContext.fillStyle = bloomGradient;
          cityContext.fill();
        }
        const bodyAlpha = selectedCity ? 0.98 : (0.12 + bright * 0.3 + easedMorph * (medium ? 0.28 : 0.1)) * (0.4 + depthCue * 0.6);
        cityContext.beginPath();
        cityContext.arc(position.x, position.y, radius, 0, TAU);
        if (selectedCity || major) {
          const bodyGradient = cityContext.createRadialGradient(position.x, position.y, 0, position.x, position.y, Math.max(radius, 0.5));
          bodyGradient.addColorStop(0, `rgba(255, 254, 242, ${Math.min(1, bodyAlpha)})`);
          bodyGradient.addColorStop(0.16, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${bodyAlpha})`);
          bodyGradient.addColorStop(0.54, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${bodyAlpha * 0.7})`);
          bodyGradient.addColorStop(1, `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, 0)`);
          cityContext.fillStyle = bodyGradient;
        } else {
          cityContext.fillStyle = `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, ${bodyAlpha})`;
        }
        cityContext.fill();
        if (easedMorph > 0.45 && (selectedCity || major || medium)) {
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, Math.max(0.45, radius * (major ? 0.32 : 0.24)), 0, TAU);
          cityContext.fillStyle = `rgba(255, 254, 242, ${(selectedCity ? 0.98 : 0.5 + bright * 0.38) * (0.45 + depthCue * 0.55)})`;
          cityContext.fill();
        }
        if (selectedCity) {
          const coreSignal = Math.min(1, Math.log1p(entry.city.meanRadiance) / Math.log1p(50));
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, Math.max(0.9, radius * 0.22 + coreSignal * 1.4), 0, TAU);
          cityContext.fillStyle = "rgba(255, 252, 239, .94)";
          cityContext.fill();
          const litSignal = Math.min(1, Math.log1p(entry.city.litAreaKm2) / Math.log1p(3500));
          const populationSignal = Math.max(0, Math.min(1, (Math.log10(entry.city.population) - 4.7) / 2.9));
          const haloRadius = radius + 3.5 + litSignal * 4.5;
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, haloRadius, 0, TAU);
          cityContext.strokeStyle = `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, .48)`;
          cityContext.lineWidth = 0.8;
          cityContext.stroke();
          const orbitRadius = haloRadius + 3 + populationSignal * 4.5;
          cityContext.setLineDash([2.2, 3.2]);
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, orbitRadius, 0, TAU);
          cityContext.strokeStyle = "rgba(239, 239, 224, .36)";
          cityContext.stroke();
          cityContext.setLineDash([]);
          const builtArc = TAU * Math.min(1, entry.city.builtSharePct / 40);
          cityContext.beginPath();
          cityContext.arc(position.x, position.y, orbitRadius + 2.4, -Math.PI / 2, -Math.PI / 2 + builtArc);
          cityContext.strokeStyle = `rgba(${markerColor[0]}, ${markerColor[1]}, ${markerColor[2]}, .82)`;
          cityContext.lineWidth = 1.25;
          cityContext.stroke();
        }
      });
      cityContext.globalCompositeOperation = "source-over";
      const labels = projected.filter((entry) => entry.visible && (
        selectedIds.has(entry.city.id)
        || relatedIds.has(entry.city.id)
        || (entry.city.rank <= 80 && entry.city.population >= 1_000_000)
      )).sort((a, b) => Number(selectedIds.has(b.city.id)) - Number(selectedIds.has(a.city.id))
        || Number(relatedIds.has(b.city.id)) - Number(relatedIds.has(a.city.id))
        || a.city.rank - b.city.rank);
      cityContext.font = "500 11px Inter, system-ui, sans-serif";
      cityContext.textBaseline = "middle";
      const occupied: { x: number; y: number; width: number }[] = [];
      labels.forEach((entry) => {
        const labelTop = cssHeight < 420 ? 20 : 145;
        const labelBottom = cssHeight < 420 ? 20 : 100;
        if (occupied.length >= 6 || entry.x < 24 || entry.y < labelTop || entry.y > cssHeight - labelBottom) return;
        const label = entry.city.name.replace(/ \(.+\)$/, "");
        const selectedCity = selectedIds.has(entry.city.id);
        const labelWidth = cityContext.measureText(label).width;
        const placement = [
          { x: entry.x + 12, y: entry.y },
          { x: entry.x - labelWidth - 12, y: entry.y },
          { x: entry.x + 12, y: entry.y - 24 },
          { x: entry.x + 12, y: entry.y + 24 },
        ].find((candidate) => candidate.x >= 24 && candidate.x + labelWidth < cssWidth - 24
          && candidate.y > labelTop && candidate.y < cssHeight - labelBottom
          && !occupied.some((box) => Math.abs(box.y - candidate.y) < 22 && candidate.x < box.x + box.width + 14 && candidate.x + labelWidth + 14 > box.x));
        if (!placement) return;
        occupied.push({ ...placement, width: labelWidth });
        cityContext.strokeStyle = "rgba(4, 7, 10, .92)";
        cityContext.lineWidth = 3;
        cityContext.strokeText(label, placement.x, placement.y);
        cityContext.fillStyle = selectedCity ? "rgba(255, 247, 222, .98)" : relatedIds.has(entry.city.id) ? "rgba(225, 225, 207, .82)" : "rgba(247, 244, 235, .65)";
        cityContext.fillText(label, placement.x, placement.y);
      });
    };

    let previous = performance.now();
    const render = (now: number) => {
      if (!showcaseIsActive()) {
        previous = now;
        animationRef.current = requestAnimationFrame(render);
        return;
      }
      resize();
      const elapsed = Math.min(50, now - previous);
      previous = now;
      const view = viewRef.current;
      const transitionStep = reducedMotionRef.current ? 1 : 1 - Math.exp(-elapsed / 560);
      view.morph += (view.target - view.morph) * transitionStep;
      const cameraTarget = cameraTargetRef.current;
      if (cameraTarget && !dragRef.current.active) {
        const yawDelta = shortestAngleDelta(view.yaw, cameraTarget.yaw);
        view.yaw += yawDelta * transitionStep;
        view.pitch += (cameraTarget.pitch - view.pitch) * transitionStep;
        view.zoom += (cameraTarget.zoom - view.zoom) * transitionStep;
        const cameraDistance = Math.abs(yawDelta)
          + Math.abs(cameraTarget.pitch - view.pitch)
          + Math.abs(cameraTarget.zoom - view.zoom);
        if (Math.abs(view.target - view.morph) < 0.004 && cameraDistance < 0.004) cameraTargetRef.current = null;
      }
      if (motionRef.current && !cameraTargetRef.current && !dragRef.current.active && now - view.lastInput > AMBIENT_RESUME_DELAY_MS) {
        const rotationSpeed = showcaseRef.current
          ? 0.00001
          : view.morph > 0.5
            ? 0.000018
            : 0.000055;
        view.yaw += elapsed * rotationSpeed;
        if (Math.abs(view.yaw) > TAU) view.yaw = normalizeAngle(view.yaw);
      }
      gl.viewport(0, 0, fieldCanvas.width, fieldCanvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      const fit = Math.min(1, fieldCanvas.width / fieldCanvas.height / 1.05);
      const framedView = { ...view, zoom: view.zoom * (fit + (1 - fit) * view.morph) };
      if (lightsTexture) {
        gl.useProgram(surfaceProgram);
        bindAttribute(surfaceAttributes.position, sphereBuffers.position, 3);
        bindAttribute(surfaceAttributes.uv, sphereBuffers.uv, 2);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sphereBuffers.index);
        gl.uniform2f(surfaceUniforms.resolution, fieldCanvas.width, fieldCanvas.height);
        gl.uniform1f(surfaceUniforms.morph, view.morph);
        gl.uniform1f(surfaceUniforms.yaw, view.yaw);
        gl.uniform1f(surfaceUniforms.pitch, view.pitch);
        gl.uniform1f(surfaceUniforms.zoom, framedView.zoom);
        gl.uniform1i(surfaceUniforms.lights, 0);
        gl.uniform2f(surfaceUniforms.texel, 1 / textureWidth, 1 / textureHeight);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, lightsTexture);
        gl.drawElements(gl.TRIANGLES, sphere.indices.length, gl.UNSIGNED_SHORT, 0);
      }
      if (pointData && pointBuffers) {
        gl.useProgram(pointProgram);
        bindAttribute(pointAttributes.globe, pointBuffers.globe, 3);
        bindAttribute(pointAttributes.cloud, pointBuffers.cloud, 3);
        bindAttribute(pointAttributes.color, pointBuffers.color, 3);
        bindAttribute(pointAttributes.light, pointBuffers.light, 1);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.uniform2f(pointUniforms.resolution, fieldCanvas.width, fieldCanvas.height);
        gl.uniform1f(pointUniforms.morph, view.morph);
        gl.uniform1f(pointUniforms.yaw, view.yaw);
        gl.uniform1f(pointUniforms.pitch, view.pitch);
        gl.uniform1f(pointUniforms.zoom, framedView.zoom);
        gl.uniform1f(pointUniforms.pixelRatio, Math.min(window.devicePixelRatio || 1, 2));
        gl.uniform1f(pointUniforms.time, reducedMotionRef.current ? 0 : now * 0.001);
        gl.drawArrays(gl.POINTS, 0, pointData.count);
      }
      drawCities(fieldCanvas.width, fieldCanvas.height, framedView, reducedMotionRef.current ? 0 : now);
      if (!portfolioReady && pointData && cities.length && Math.abs(view.morph - view.target) < 0.001) {
        portfolioReady = true;
        notifyShowcaseReady();
      }
      if (!document.hidden) animationRef.current = requestAnimationFrame(render);
    };

    const handleVisibilityChange = () => {
      cancelAnimationFrame(animationRef.current);
      if (document.hidden) return;
      previous = performance.now();
      animationRef.current = requestAnimationFrame(render);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    animationRef.current = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(animationRef.current);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      if (lightsTexture) gl.deleteTexture(lightsTexture);
      gl.deleteProgram(pointProgram);
      gl.deleteProgram(surfaceProgram);
    };
  }, [cities, onReady]);

  const nearestCity = useCallback((x: number, y: number) => {
    let nearest: ProjectedCity | null = null;
    let bestDistance = 15;
    for (const entry of cityPositionsRef.current) {
      if (!entry.visible) continue;
      const distance = Math.hypot(entry.x - x, entry.y - y);
      if (distance < bestDistance) {
        nearest = entry;
        bestDistance = distance;
      }
    }
    return nearest;
  }, []);

  const pointerPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  return (
    <div className="field-wrap">
      <canvas ref={fieldCanvasRef} className="light-field" aria-hidden="true" />
      <canvas
        ref={cityCanvasRef}
        className="city-field"
        aria-label="Interactive field of 2025 urban lights. Drag to rotate and select a city star."
        role="img"
        tabIndex={0}
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-"].includes(event.key)) return;
          event.preventDefault();
          cameraTargetRef.current = null;
          const view = viewRef.current;
          if (event.key === "ArrowLeft") view.yaw -= 0.08;
          if (event.key === "ArrowRight") view.yaw += 0.08;
          if (event.key === "ArrowUp") view.pitch = Math.max(-1.28, view.pitch - 0.08);
          if (event.key === "ArrowDown") view.pitch = Math.min(1.28, view.pitch + 0.08);
          if (event.key === "+" || event.key === "=") view.zoom = Math.min(5.2, view.zoom * 1.1);
          if (event.key === "-") view.zoom = Math.max(0.72, view.zoom / 1.1);
          view.lastInput = performance.now();
        }}
        onPointerDown={(event) => {
          const point = pointerPosition(event);
          cameraTargetRef.current = null;
          dragRef.current = { active: true, x: point.x, y: point.y, moved: 0 };
          viewRef.current.lastInput = performance.now();
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const point = pointerPosition(event);
          const drag = dragRef.current;
          if (drag.active) {
            const dx = point.x - drag.x;
            const dy = point.y - drag.y;
            drag.x = point.x;
            drag.y = point.y;
            drag.moved += Math.abs(dx) + Math.abs(dy);
            viewRef.current.yaw += dx * 0.0048;
            viewRef.current.pitch = Math.max(-1.28, Math.min(1.28, viewRef.current.pitch + dy * 0.0042));
            viewRef.current.lastInput = performance.now();
            onHover(null);
          } else {
            const hit = nearestCity(point.x, point.y);
            const bounds = event.currentTarget.getBoundingClientRect();
            onHover(hit ? { city: hit.city, x: hit.x + bounds.left, y: hit.y + bounds.top } : null);
          }
        }}
        onPointerUp={(event) => {
          const point = pointerPosition(event);
          const drag = dragRef.current;
          drag.active = false;
          if (drag.moved < 7) {
            const hit = nearestCity(point.x, point.y);
            if (hit) onSelect(hit.city);
          }
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { dragRef.current.active = false; }}
        onPointerLeave={() => { if (!dragRef.current.active) onHover(null); }}
        onWheel={(event) => {
          event.preventDefault();
          cameraTargetRef.current = null;
          viewRef.current.zoom = Math.max(0.72, Math.min(5.2, viewRef.current.zoom * Math.exp(-event.deltaY * 0.001)));
          viewRef.current.lastInput = performance.now();
        }}
      />
    </div>
  );
});

RadianceField.displayName = "RadianceField";

function formatPopulation(value: number) {
  return new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatNumber(value: number, digits = 1) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(value);
}

function cityLabel(city: City) {
  return city.name.replace(/ \(([^)]+)\)$/, " / $1");
}

function cityMapStyle(city: City, zoom = 1) {
  const mapX = ((city.lon + 180) / 360) * 100;
  const mapY = ((90 - city.lat) / 180) * 100;
  const mapScaleY = 5200 * zoom;
  const mapScaleX = mapScaleY * Math.max(Math.cos((city.lat * Math.PI) / 180), 0.2);
  const mapPositionX = ((0.5 - (mapScaleX / 100) * (mapX / 100)) / (1 - mapScaleX / 100)) * 100;
  const mapPositionY = ((0.5 - (mapScaleY / 100) * (mapY / 100)) / (1 - mapScaleY / 100)) * 100;
  return {
    "--map-x": `${mapPositionX}%`,
    "--map-y": `${mapPositionY}%`,
    "--map-scale-x": `${mapScaleX}%`,
    "--map-scale-y": `${mapScaleY}%`,
  } as React.CSSProperties;
}

function CityPortrait({ city, mode, onOpen }: { city: City; mode: ViewMode; onOpen: () => void }) {
  const starSize = 18 + Math.pow(city.brightness / 100, 2.7) * 46;
  const coreSignal = Math.min(1, Math.log1p(city.meanRadiance) / Math.log1p(50));
  const litSignal = Math.min(1, Math.log1p(city.litAreaKm2) / Math.log1p(3500));
  const populationSignal = Math.max(0, Math.min(1, (Math.log10(city.population) - 4.7) / 2.9));
  const coreSize = 5 + coreSignal * 11;
  const haloSize = starSize + 4 + litSignal * 12;
  const orbitSize = Math.max(haloSize + 12, 32 + populationSignal * 62);
  const starRgb = balanceColor(city.lightPopulationBalance);
  const starOffsetX = (hash(city.id * 2.17) - 0.5) * 13;
  const starOffsetY = (hash(city.id * 4.31) - 0.5) * 10;
  const style = {
    ...cityMapStyle(city),
    "--star-size": `${starSize}px`,
    "--core-size": `${coreSize}px`,
    "--halo-size": `${haloSize}px`,
    "--orbit-size": `${orbitSize}px`,
    "--outer-size": `${orbitSize + 16}px`,
    "--star-rgb": starRgb.join(", "),
    "--star-x": `${starOffsetX}px`,
    "--star-y": `${starOffsetY}px`,
  } as React.CSSProperties;

  return (
    <button className={`city-portrait portrait-${mode}`} style={style} aria-label={mode === "globe" ? `Open a flat night-light view around ${city.name}` : `Inspect the city fingerprint for ${city.name}`} onClick={onOpen}>
      {mode === "globe" ? (
        <>
          <div className="map-focus" aria-hidden="true"><i /></div>
          <div className="map-orientation" aria-hidden="true"><b>N</b><i /></div>
          <div className="map-scale" aria-hidden="true"><i /><b>100 km</b></div>
          <span>Local radiance field</span>
        </>
      ) : (
        <>
          <div className="portrait-dust" aria-hidden="true" />
          <div className="portrait-star" aria-hidden="true">
            <b /><em /><i />
            <svg className="portrait-arc" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" pathLength="100" strokeDasharray={`${Math.min(100, city.builtSharePct / 40 * 100)} 100`} /></svg>
          </div>
          <div className="fingerprint-key">Core · mean radiance<br />Glow · total signal<br />Halo · lit footprint<br />Orbit · population<br />Arc · built-up share</div>
          <span>{balanceLabel(city.lightPopulationBalance)}</span>
        </>
      )}
    </button>
  );
}

interface Counterpart {
  city: City;
  title: string;
  detail: string;
}

function cityFeatureVector(city: City) {
  return [
    city.brightness / 100,
    Math.max(0, Math.min(1, (Math.log10(city.population) - 4.7) / 2.9)),
    Math.max(0, Math.min(1, (Math.log10(Math.max(city.density, 1)) - 2.7) / 1.7)),
    Math.max(0, Math.min(1, Math.log1p(city.litAreaKm2) / Math.log1p(3500))),
  ];
}

function findCounterparts(cities: City[], anchor: City): Counterpart[] {
  const anchorVector = cityFeatureVector(anchor);
  const pool = cities.filter((city) => city.id !== anchor.id && city.country !== anchor.country && city.plausibility >= 2);
  const distance = (city: City) => {
    const vector = cityFeatureVector(city);
    return Math.hypot(...vector.map((value, index) => value - anchorVector[index]));
  };
  const closest = [...pool].sort((a, b) => distance(a) - distance(b))[0];
  const populationPeer = [...pool].sort((a, b) => {
    const aVector = cityFeatureVector(a);
    const bVector = cityFeatureVector(b);
    return (Math.abs(aVector[1] - anchorVector[1]) * 3 - Math.abs(aVector[0] - anchorVector[0]))
      - (Math.abs(bVector[1] - anchorVector[1]) * 3 - Math.abs(bVector[0] - anchorVector[0]));
  }).find((city) => city.id !== closest?.id);
  const lightPeer = [...pool].sort((a, b) => {
    const aVector = cityFeatureVector(a);
    const bVector = cityFeatureVector(b);
    return (Math.abs(aVector[0] - anchorVector[0]) * 3 - Math.abs(aVector[1] - anchorVector[1]))
      - (Math.abs(bVector[0] - anchorVector[0]) * 3 - Math.abs(bVector[1] - anchorVector[1]));
  }).find((city) => city.id !== closest?.id && city.id !== populationPeer?.id);
  const matches: Counterpart[] = [];
  if (closest) matches.push({ city: closest, title: "Closest urban twin", detail: "Light, population, density + footprint" });
  if (populationPeer) {
    const difference = Math.abs(populationPeer.brightness - anchor.brightness).toFixed(0);
    matches.push({ city: populationPeer, title: "Population peer", detail: `${difference}-point light contrast` });
  }
  if (lightPeer) {
    const ratio = Math.max(lightPeer.population, anchor.population) / Math.max(1, Math.min(lightPeer.population, anchor.population));
    matches.push({ city: lightPeer, title: "Light peer", detail: `${ratio.toFixed(1)}× population contrast` });
  }
  return matches;
}

function FocusDialog({ cities, onClose }: { cities: City[]; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [split, setSplit] = useState(50);
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingSplitRef = useRef(false);
  const primary = cities[0];
  const secondary = cities[1];
  if (!primary) return null;
  const updateSplitFromPointer = (clientX: number) => {
    const bounds = stageRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setSplit(Math.max(8, Math.min(92, (clientX - bounds.left) / bounds.width * 100)));
  };
  return (
    <div className="focus-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="focus-dialog" role="dialog" aria-modal="true" aria-labelledby="focus-title">
        <header>
          <div><p>North-up radiance study · 2025</p><h2 id="focus-title">{secondary ? "Aligned city comparison" : cityLabel(primary)}</h2></div>
          <button onClick={onClose} aria-label="Close flat focus view">×</button>
        </header>
        <div className="focus-map-stage" ref={stageRef}>
          <div className="focus-map-layer primary" style={cityMapStyle(primary, zoom)} />
          {secondary && <div className="focus-map-layer secondary" style={{ ...cityMapStyle(secondary, zoom), clipPath: `inset(0 0 0 ${split}%)` }} />}
          <div className="focus-city-label primary"><span>A</span><strong>{cityLabel(primary)}</strong><small>{primary.country}</small></div>
          {secondary && <div className="focus-city-label secondary"><span>B</span><strong>{cityLabel(secondary)}</strong><small>{secondary.country}</small></div>}
          <div className="focus-cross" aria-hidden="true"><i /></div>
          {secondary && (
            <div
              className="focus-divider"
              style={{ left: `${split}%` }}
              role="slider"
              tabIndex={0}
              aria-label="Reveal more of either city"
              aria-valuemin={8}
              aria-valuemax={92}
              aria-valuenow={Math.round(split)}
              onPointerDown={(event) => {
                draggingSplitRef.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
                updateSplitFromPointer(event.clientX);
              }}
              onPointerMove={(event) => {
                if (draggingSplitRef.current) updateSplitFromPointer(event.clientX);
              }}
              onPointerUp={(event) => {
                draggingSplitRef.current = false;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onPointerCancel={() => { draggingSplitRef.current = false; }}
              onLostPointerCapture={() => { draggingSplitRef.current = false; }}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  setSplit((value) => Math.max(8, value - 2));
                }
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  setSplit((value) => Math.min(92, value + 2));
                }
              }}
            ><i /></div>
          )}
          <div className="focus-north" aria-hidden="true"><b>N</b><i /></div>
          <div className="focus-distance" aria-hidden="true" style={{ "--distance-width": `${Math.round(88 * zoom)}px` } as React.CSSProperties}><i /><span>100 km</span></div>
        </div>
        <div className="focus-controls">
          <div><span>Regional scale</span><button onClick={() => setZoom((value) => Math.max(0.72, value - 0.18))} aria-label="Zoom out">−</button><strong>{zoom.toFixed(1)}×</strong><button onClick={() => setZoom((value) => Math.min(2.1, value + 0.18))} aria-label="Zoom in">+</button></div>
          {secondary && <small className="focus-drag-hint">Drag the divider directly across the light field</small>}
        </div>
        <div className={`focus-metrics ${secondary ? "paired" : ""}`}>
          {cities.map((city) => (
            <article key={city.id}>
              <strong>{cityLabel(city)}</strong>
              <dl>
                <div><dt>Population</dt><dd>{formatPopulation(city.population)}</dd></div>
                <div><dt>Density</dt><dd>{formatNumber(city.density, 0)}/km²</dd></div>
                <div><dt>Built-up</dt><dd>{formatNumber(city.builtUpAreaKm2, 0)} km²</dd></div>
                <div><dt>Mean radiance</dt><dd>{formatNumber(city.meanRadiance)} nW/cm²/sr</dd></div>
              </dl>
            </article>
          ))}
        </div>
        <footer>Both fields are centred on the GHSL city centroid and rendered at the same physical scale. The split compares spatial form, not identical street geometry.</footer>
      </section>
    </div>
  );
}

export function RadianceExplorer() {
  const fieldRef = useRef<FieldHandle>(null);
  const urlStateAppliedRef = useRef(false);
  const [cities, setCities] = useState<City[]>([]);
  const [mode, setMode] = useState<ViewMode>("globe");
  const [motion, setMotion] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const showcase = useSyncExternalStore(subscribeToUrlState, readShowcaseState, readServerShowcaseState);
  const [hovered, setHovered] = useState<HoveredCity | null>(null);
  const [selected, setSelected] = useState<City[]>([]);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [pointCount, setPointCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [urlStateReady, setUrlStateReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/data/radiance/cities-2025.json", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("The city-light index could not be loaded.");
        return response.json() as Promise<City[]>;
      })
      .then(setCities)
      .catch((reason: unknown) => {
        if ((reason as Error).name !== "AbortError") setError((reason as Error).message);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyPreference = () => {
      setReducedMotion(preference.matches);
      if (preference.matches) setMotion(false);
    };
    applyPreference();
    preference.addEventListener("change", applyPreference);
    return () => preference.removeEventListener("change", applyPreference);
  }, []);

  useEffect(() => {
    if (!cities.length || urlStateAppliedRef.current) return;
    const parameters = new URLSearchParams(window.location.search);
    const embeddedShowcase = parameters.get("showcase") === "1" || parameters.get("embed") === "1";
    const urlMode: ViewMode = parameters.get("view") === "constellation" || (embeddedShowcase && parameters.get("view") !== "earth")
      ? "nebula"
      : "globe";
    const selectedIds = (parameters.get("city") || "")
      .split(",")
      .map((value) => Number.parseInt(value, 10))
      .filter(Number.isFinite)
      .slice(0, 2);
    const urlCities = selectedIds
      .map((id) => cities.find((city) => city.id === id))
      .filter((city): city is City => Boolean(city));
    setMode(urlMode);
    setSelected(urlCities);
    urlStateAppliedRef.current = true;
    setUrlStateReady(true);
    if (urlCities[0]) {
      requestAnimationFrame(() => requestAnimationFrame(() => fieldRef.current?.focusCity(urlCities[0])));
    }
  }, [cities]);

  useEffect(() => {
    if (!urlStateAppliedRef.current) return;
    const parameters = new URLSearchParams(window.location.search);
    parameters.set("view", mode === "nebula" ? "constellation" : "earth");
    if (selected.length) parameters.set("city", selected.map((city) => city.id).join(","));
    else parameters.delete("city");
    const queryString = parameters.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}${window.location.hash}`);
  }, [mode, selected]);

  const results = useMemo(() => {
    const value = query.trim().toLocaleLowerCase();
    if (!value) return [];
    return cities
      .filter((city) => `${city.name} ${city.country}`.toLocaleLowerCase().includes(value))
      .slice(0, 7);
  }, [cities, query]);

  const counterparts = useMemo(
    () => selected.length === 1 ? findCounterparts(cities, selected[0]) : [],
    [cities, selected],
  );

  const chooseCity = useCallback((city: City) => {
    setSelected((current) => {
      if (current.some((candidate) => candidate.id === city.id)) return current;
      return current.length < 2 ? [...current, city] : [city];
    });
    setQuery("");
    setSearchFocused(false);
    fieldRef.current?.focusCity(city);
  }, []);

  const handleCanvasSelect = useCallback((city: City) => {
    setSelected((current) => {
      if (current.some((candidate) => candidate.id === city.id)) {
        return current.filter((candidate) => candidate.id !== city.id);
      }
      return current.length < 2 ? [...current, city] : [city];
    });
  }, []);

  const randomCity = () => {
    if (!cities.length) return;
    const pool = cities.slice(0, 420);
    chooseCity(pool[Math.floor(Math.random() * pool.length)]);
  };

  if (error) {
    return <main className="fatal-state"><p>Radiance could not start</p><h1>{error}</h1></main>;
  }

  return (
    <main className={`radiance-app mode-${mode} selection-${selected.length}${showcase ? " showcase-mode" : ""}${showcase && !urlStateReady ? " showcase-pending" : ""}`}>
      <div className="cosmic-haze" aria-hidden="true" />
      <RadianceField
        ref={fieldRef}
        cities={cities}
        mode={mode}
        motion={motion && !reducedMotion}
        reducedMotion={reducedMotion}
        showcase={showcase}
        selected={selected}
        relatedCities={counterparts.map((match) => match.city)}
        onHover={setHovered}
        onSelect={handleCanvasSelect}
        onReady={setPointCount}
      />

      <header className="brand-lockup">
        <p className="eyebrow">A portrait of Earth after dark</p>
        <h1>Radiance</h1>
        <p className="brand-tagline">The night has another geography.</p>
        <div className="period-lockup" aria-label="Dataset year and source">
          <span>NASA Black Marble</span><strong>2025</strong>
        </div>
      </header>

      {!selected.length && <div className="field-invitation">
        <span>Drag to explore · scroll to get closer</span>
        <button onClick={() => setMode(mode === "globe" ? "nebula" : "globe")}>
          {mode === "globe" ? "Release into Constellation" : "Return to Earth"}<span aria-hidden="true">↗</span>
        </button>
      </div>}

      <div className="top-controls">
        <div className="mode-switch" aria-label="Radiance view">
          <button className={mode === "globe" ? "active" : ""} aria-pressed={mode === "globe"} onClick={() => setMode("globe")}>
            <i className="globe-icon" aria-hidden="true" />Earth
          </button>
          <button className={mode === "nebula" ? "active" : ""} aria-pressed={mode === "nebula"} onClick={() => setMode("nebula")}>
            <i className="nebula-icon" aria-hidden="true" />Constellation
          </button>
        </div>
        <button className="guide-button" onClick={() => setGuideOpen(true)}><span aria-hidden="true">i</span>Guide</button>
      </div>

      <section className="explore-panel" aria-label="Find a city">
        <div className="explore-heading">
          <div><span>City signals</span><strong>{cities.length ? cities.length.toLocaleString() : "—"}</strong></div>
          <button onClick={randomCity}>Surprise me</button>
        </div>
        <label className="search-field">
          <span aria-hidden="true" />
          <input
            value={query}
            placeholder="Find a city or country"
            onFocus={() => setSearchFocused(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setSearchFocused(true);
            }}
            aria-label="Find a city or country"
          />
        </label>
        {searchFocused && query && (
          <div className="search-results">
            {results.length ? results.map((city) => (
              <button key={city.id} onPointerDown={(event) => event.preventDefault()} onClick={() => chooseCity(city)}>
                <span><strong>{cityLabel(city)}</strong><small>{city.country}</small></span>
                <em>{city.brightness.toFixed(0)}</em>
              </button>
            )) : <p>No indexed city matches that search.</p>}
          </div>
        )}
        <div className="explore-meta">
          <span><i />Drag to orbit</span>
          <span>Scroll to zoom</span>
          <span>Select two to compare</span>
        </div>
      </section>

      {selected.length > 0 && (
        <section className={`comparison-panel count-${selected.length}`} aria-label="Selected city comparison">
          <header>
            <div><span>{selected.length === 2 ? (mode === "globe" ? "Surface comparison" : "Star comparison") : "Selected signal"}</span><strong>{selected.length}/2</strong></div>
            <button aria-label="Clear selected cities" onClick={() => setSelected([])}>×</button>
          </header>
          <div className="comparison-cities">
            {selected.map((city) => (
              <article key={city.id}>
                <button className="remove-city" aria-label={`Remove ${city.name}`} onClick={() => setSelected((current) => current.filter((candidate) => candidate.id !== city.id))}>×</button>
                <span>#{city.rank.toLocaleString()} by light index</span>
                <h2>{cityLabel(city)}</h2>
                <p>{city.country}</p>
                <CityPortrait city={city} mode={mode} onOpen={() => setFocusOpen(true)} />
                <div className="signal-number"><strong>{city.brightness.toFixed(1)}</strong><small>/ 100<br />brightness</small></div>
                <dl>
                  <div><dt>Population</dt><dd>{formatPopulation(city.population)}</dd></div>
                  <div><dt>Lit footprint</dt><dd>{formatNumber(city.litAreaKm2, 0)} km²</dd></div>
                  <div><dt>Mean radiance</dt><dd>{formatNumber(city.meanRadiance)} nW/cm²/sr</dd></div>
                </dl>
                <details className="more-measurements"><summary>More measurements</summary><dl>
                  <div><dt>Density</dt><dd>{formatNumber(city.density, 0)}/km²</dd></div>
                  <div><dt>Built-up area</dt><dd>{formatNumber(city.builtUpAreaKm2, 0)} km²</dd></div>
                  <div><dt>Peak radiance</dt><dd>{formatNumber(city.peakRadiance)} nW/cm²/sr</dd></div>
                </dl></details>
                <div className="balance-readout"><i style={{ background: `rgb(${balanceColor(city.lightPopulationBalance).join(",")})` }} /><span>{balanceLabel(city.lightPopulationBalance)}</span><strong>{city.lightPopulationBalance.toFixed(0)}</strong></div>
              </article>
            ))}
            {selected.length === 1 && (
              <details className="counterpart-panel" key={selected[0].id}>
                <summary>Find a counterpart <span aria-hidden="true">+</span></summary>
                <p>Matches are computed from the complete 2025 city field.</p>
                <div>
                  {counterparts.map((match) => (
                    <button key={match.city.id} onClick={() => chooseCity(match.city)}>
                      <i style={{ background: `rgb(${balanceColor(match.city.lightPopulationBalance).join(",")})` }} />
                      <span><em>{match.title}</em><strong>{cityLabel(match.city)}</strong><small>{match.city.country} · {match.detail}</small></span>
                      <b>+</b>
                    </button>
                  ))}
                </div>
                <button className="search-another" onClick={() => document.querySelector<HTMLInputElement>(".search-field input")?.focus()}>Search for another city</button>
              </details>
            )}
          </div>
          <footer>{mode === "globe" ? "Select either map to open the aligned flat comparison." : "Core: mean radiance · glow: total signal · halo: lit footprint · dashed orbit: population · outer arc: built-up share."} Brightness is comparative, not electrical output.</footer>
        </section>
      )}

      {hovered && !selected.some((city) => city.id === hovered.city.id) && (
        <div className="city-tooltip" style={{ left: hovered.x, top: hovered.y }}>
          <span>{hovered.city.country}</span>
          <strong>{cityLabel(hovered.city)}</strong>
          <small>{mode === "nebula" ? balanceLabel(hovered.city.lightPopulationBalance) : `Brightness ${hovered.city.brightness.toFixed(0)}`} · click to select</small>
        </div>
      )}

      <section className="spectrum-dock" aria-label="Brightness legend and ambient motion">
        <div className="spectrum-copy"><span>{mode === "globe" ? "Relative brightness" : "Light / population"}</span><small>{mode === "globe" ? "faint settlement" : "population-heavy"}</small></div>
        <div className={`spectrum-ramp ${mode === "nebula" ? "balance" : ""}`}><i /><i /><i /><i /><i /></div>
        <div className="spectrum-end"><small>{mode === "globe" ? "urban core" : "radiance-heavy"}</small><strong>{mode === "globe" ? "≈4.9 km global grid" : "neutral = median balance"}</strong></div>
        <button className={motion && !reducedMotion ? "active" : ""} aria-pressed={motion && !reducedMotion} disabled={reducedMotion} onClick={() => setMotion((value) => !value)}>
          <i aria-hidden="true" />{reducedMotion ? "Motion reduced" : "Ambient drift"}
        </button>
      </section>

      <div className="data-note">
        <span>{pointCount ? `${pointCount.toLocaleString()} sampled light points` : "Sampling annual light field…"}</span>
        <span>{mode === "nebula" ? "data neighbourhoods · colour light/pop · depth population" : "GHSL urban centres"}</span>
      </div>

      {guideOpen && urlStateReady && !showcase && (
        <div className="guide-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setGuideOpen(false); }}>
          <section className="guide-panel" role="dialog" aria-modal="true" aria-labelledby="guide-title">
            <button className="guide-close" onClick={() => setGuideOpen(false)} aria-label="Close guide">×</button>
            <p className="eyebrow">How to explore</p>
            <h2 id="guide-title">Cities become a constellation.</h2>
            <p className="guide-intro">Radiance begins with no borders, coastlines, or basemap. The world appears only through annual nighttime radiance—and then comes apart.</p>
            <div className="guide-steps">
              <article><span>01</span><div><h3>Read the planet</h3><p>Drag the light field to orbit. Roads, settlements, and urban regions form geography without a drawn map.</p></div></article>
              <article><span>02</span><div><h3>Explore neighbourhoods</h3><p>Constellation loosely groups cities by light-to-population balance and density, then uses seeded scatter for an organic field. Population still comes forward in depth.</p></div></article>
              <article><span>03</span><div><h3>Compare fingerprints</h3><p>Core, glow, halo, orbit, and outer arc separate mean radiance, total signal, footprint, population, and built-up share.</p></div></article>
            </div>
            <div className="method-note"><strong>What brightness and colour mean</strong><p>NASA VNP46A4 annual radiance is locally background-corrected across GHSL 2025 urban footprints. In Constellation, cool colour means less observed light relative to population, warm means more, and neutral sits near the global median. These are comparative satellite signals, not electricity use.</p></div>
            <footer><span>NASA Black Marble · GHSL / UN World Urbanization Prospects</span><button onClick={() => setGuideOpen(false)}>Enter the light field</button></footer>
          </section>
        </div>
      )}

      {focusOpen && selected.length > 0 && <FocusDialog cities={selected} onClose={() => setFocusOpen(false)} />}
    </main>
  );
}
