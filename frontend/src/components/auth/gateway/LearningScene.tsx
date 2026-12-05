"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Float, useAnimations, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Group, InstancedMesh, MathUtils, Object3D, PCFShadowMap } from "three";

// @react-three/fiber 9 still creates THREE.Clock internally; drop only that known warning.
const CLOCK_WARNING = "THREE.Clock: This module has been deprecated";
if (typeof window !== "undefined") {
  const patched = window as Window & { __newtozClockWarnFiltered?: boolean };
  if (!patched.__newtozClockWarnFiltered) {
    patched.__newtozClockWarnFiltered = true;
    const warn = console.warn.bind(console);
    console.warn = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes(CLOCK_WARNING)) return;
      warn(...args);
    };
  }
}

const subscribeMedia = (callback: () => void) => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mobile = window.matchMedia("(max-width: 640px)");
  reduced.addEventListener("change", callback);
  mobile.addEventListener("change", callback);
  return () => {
    reduced.removeEventListener("change", callback);
    mobile.removeEventListener("change", callback);
  };
};
const reducedSnapshot = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobileSnapshot = () => window.matchMedia("(max-width: 640px)").matches;
const serverSnapshot = () => true;

function Book({ color, position, rotation }: {
  color: string;
  position: [number, number, number];
  rotation: [number, number, number];
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[0.95, 0.16, 0.72]} />
        <meshStandardMaterial color={color} roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.09, 0]}>
        <boxGeometry args={[0.87, 0.12, 0.66]} />
        <meshStandardMaterial color="#f8f6e9" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.17, 0]} castShadow>
        <boxGeometry args={[0.95, 0.045, 0.72]} />
        <meshStandardMaterial color={color} roughness={0.45} />
      </mesh>
    </group>
  );
}

function Pencil({ position, rotation }: {
  position: [number, number, number];
  rotation: [number, number, number];
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh castShadow>
        <cylinderGeometry args={[0.075, 0.075, 1.15, 6]} />
        <meshStandardMaterial color="#45c7b3" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.68, 0]} castShadow>
        <coneGeometry args={[0.075, 0.22, 6]} />
        <meshStandardMaterial color="#e5c6a0" />
      </mesh>
      <mesh position={[0, 0.79, 0]}>
        <coneGeometry args={[0.025, 0.07, 6]} />
        <meshStandardMaterial color="#17334b" />
      </mesh>
    </group>
  );
}

function Particles({ count }: { count: number }) {
  const mesh = useRef<InstancedMesh>(null);
  const positions = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = i * 2.4;
    const radius = 2.1 + (i % 5) * 0.3;
    return [Math.cos(angle) * radius, ((i * 13) % 31) / 10 - 1.4, Math.sin(angle) * 1.3] as const;
  }), [count]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const dummy = new Object3D();
    positions.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(0.7 + (i % 3) * 0.25);
      dummy.updateMatrix();
      mesh.current?.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [positions]);
  return (
    <instancedMesh key={count} ref={mesh} args={[undefined, undefined, count]}>
      <sphereGeometry args={[0.04, 6, 6]} />
      <meshBasicMaterial color="#68cfc0" />
    </instancedMesh>
  );
}

// Supply a licensed, rigged Tozy GLB through tozyModelUrl when one is available.
function TozyModel({ url, reduced }: { url: string; reduced: boolean }) {
  const { scene, animations } = useGLTF(url);
  const model = useRef<Group>(null);
  const { actions } = useAnimations(animations, model);
  useEffect(() => {
    if (reduced) return;
    const idle = Object.entries(actions).find(([name]) => /idle/i.test(name))?.[1];
    idle?.reset().fadeIn(0.3).play();
    return () => { idle?.fadeOut(0.3); };
  }, [actions, reduced]);
  return <group ref={model} position={[0, -0.75, 0]}><primitive object={scene} /></group>;
}

function SideObjects({ reduced }: { reduced: boolean }) {
  const width = useThree((state) => state.viewport.width);
  if (width < 10) return null;

  const side = Math.min(width * 0.34, 6.5);
  return (
    <>
      <Float speed={reduced ? 0 : 0.8} floatIntensity={0.25} rotationIntensity={0.15}>
        <group position={[-side, -0.3, -0.5]}>
          <Book color="#173c5c" position={[0, -0.65, 0]} rotation={[0, 0.15, 0.08]} />
          <Book color="#76cdbb" position={[0.05, -0.35, 0]} rotation={[0, -0.18, -0.08]} />
          <Pencil position={[-0.7, 0.35, 0]} rotation={[0, 0, -0.55]} />
          <mesh position={[0.45, 0.65, -0.2]} rotation={[0.2, 0.4, 0]} castShadow>
            <octahedronGeometry args={[0.32]} />
            <meshStandardMaterial color="#9adfd2" metalness={0.2} roughness={0.3} />
          </mesh>
        </group>
      </Float>
      <Float speed={reduced ? 0 : 1} floatIntensity={0.3} rotationIntensity={0.15}>
        <group position={[side, 0, -0.5]}>
          <mesh castShadow>
            <sphereGeometry args={[0.48, 24, 16]} />
            <meshStandardMaterial color="#8ad6cb" metalness={0.15} roughness={0.3} />
          </mesh>
          <mesh rotation={[0.8, 0.25, 0.3]}>
            <torusGeometry args={[0.7, 0.035, 8, 48]} />
            <meshStandardMaterial color="#2a7180" metalness={0.4} roughness={0.3} />
          </mesh>
          <mesh rotation={[0.1, 0.9, 0.4]}>
            <torusGeometry args={[0.7, 0.025, 8, 48]} />
            <meshStandardMaterial color="#d5aa62" metalness={0.45} roughness={0.3} />
          </mesh>
          <Book color="#173c5c" position={[0.15, -1.05, 0]} rotation={[0.15, -0.35, -0.12]} />
          <mesh position={[-0.8, 0.85, 0]} rotation={[0.2, 0.5, 0]}>
            <icosahedronGeometry args={[0.2, 0]} />
            <meshStandardMaterial color="#f0c77d" metalness={0.2} roughness={0.4} />
          </mesh>
        </group>
      </Float>
    </>
  );
}

function WebGLContextEvents() {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleLost = (event: Event) => {
      event.preventDefault();
      console.warn("Newtoz 3D scene lost its WebGL context; waiting for the browser to restore it.");
    };
    const handleRestored = () => {
      console.info("Newtoz 3D scene WebGL context restored.");
    };
    canvas.addEventListener("webglcontextlost", handleLost);
    canvas.addEventListener("webglcontextrestored", handleRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
    };
  }, [gl]);

  return null;
}

function World({ reduced, mobile, tozyModelUrl }: {
  reduced: boolean;
  mobile: boolean;
  tozyModelUrl?: string;
}) {
  const world = useRef<Group>(null);
  const pointer = useRef({ x: 0, y: 0, scroll: 0 });

  useEffect(() => {
    if (reduced) return;
    const move = (event: PointerEvent) => {
      pointer.current.x = event.clientX / window.innerWidth - 0.5;
      pointer.current.y = event.clientY / window.innerHeight - 0.5;
    };
    const scroll = () => { pointer.current.scroll = Math.min(window.scrollY / window.innerHeight, 1); };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", scroll);
    };
  }, [reduced]);

  useFrame((state, delta) => {
    if (reduced) return;
    state.camera.position.x = MathUtils.damp(state.camera.position.x, pointer.current.x * 0.45, 2, delta);
    state.camera.position.y = MathUtils.damp(state.camera.position.y, 0.9 - pointer.current.y * 0.25 + pointer.current.scroll * 0.2, 2, delta);
    state.camera.lookAt(0, 0, 0);
    if (world.current) world.current.rotation.y = MathUtils.damp(world.current.rotation.y, pointer.current.x * 0.1, 2, delta);
  });

  return (
    <>
      <ambientLight intensity={1.4} />
      <directionalLight position={[4, 7, 5]} intensity={2.2} castShadow={!mobile} shadow-mapSize={[512, 512]} />
      <pointLight position={[-3, 2, 2]} color="#77e9d1" intensity={18} distance={10} />
      <group ref={world}>
        <mesh position={[0, -1.38, 0]} receiveShadow>
          <cylinderGeometry args={[1.45, 1.6, 0.15, 48]} />
          <meshStandardMaterial color="#d9f3ed" metalness={0.12} roughness={0.28} />
        </mesh>
        <mesh position={[0, -1.47, 0]} receiveShadow>
          <cylinderGeometry args={[1.6, 1.7, 0.08, 48]} />
          <meshStandardMaterial color="#77cbbb" metalness={0.25} roughness={0.35} />
        </mesh>
        <Float speed={reduced ? 0 : 1.2} floatIntensity={0.35} rotationIntensity={0.25}>
          <Book color="#173c5c" position={[-2.2, 0.4, 0]} rotation={[0.2, 0.5, 0.32]} />
          <Book color="#68cbb7" position={[2.1, -0.25, 0]} rotation={[-0.2, -0.4, -0.24]} />
          <Pencil position={[2.3, 1, -0.3]} rotation={[0.1, 0, -0.8]} />
          <Pencil position={[-2.65, -0.65, -0.2]} rotation={[0, 0.1, 0.95]} />
          <mesh position={[-1.55, 1.25, -0.3]} rotation={[0.3, 0.3, 0]} castShadow>
            <icosahedronGeometry args={[0.24, 0]} />
            <meshStandardMaterial color="#8cdacb" metalness={0.25} roughness={0.3} />
          </mesh>
          <mesh position={[1.55, 1.4, -0.4]} rotation={[0.5, 0.2, 0]} castShadow>
            <torusGeometry args={[0.25, 0.07, 12, 32]} />
            <meshStandardMaterial color="#a6d9e3" metalness={0.35} roughness={0.25} />
          </mesh>
        </Float>
        <SideObjects reduced={reduced} />
        {tozyModelUrl && <Suspense fallback={null}><TozyModel url={tozyModelUrl} reduced={reduced} /></Suspense>}
        <Particles count={mobile ? 12 : 28} />
      </group>
    </>
  );
}

export default function LearningScene({ tozyModelUrl }: { tozyModelUrl?: string }) {
  const reduced = useSyncExternalStore(subscribeMedia, reducedSnapshot, serverSnapshot);
  const mobile = useSyncExternalStore(subscribeMedia, mobileSnapshot, serverSnapshot);
  return (
    <Canvas
      camera={{ position: [0, 0.9, 7], fov: 40 }}
      gl={{ alpha: true }}
      dpr={[1, mobile ? 1 : 1.5]}
      shadows={mobile ? false : { type: PCFShadowMap }}
      frameloop={reduced ? "demand" : "always"}
      fallback={<div className="gateway-scene-fallback" />}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
      }}
    >
      <Suspense fallback={null}>
        <WebGLContextEvents />
        <World reduced={reduced} mobile={mobile} tozyModelUrl={tozyModelUrl} />
      </Suspense>
    </Canvas>
  );
}
