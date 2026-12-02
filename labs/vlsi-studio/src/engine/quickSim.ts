import { ExtractedMosfet, ExtractedNet, ExtractedPassive } from '../types/vlsi';

export type SimNodeKind = 'digital' | 'analog' | 'contend' | 'float';

export interface SimResult {
  nodeVoltages: Record<string, number>;
  mosfetStates: Record<string, 'ON' | 'OFF'>;
  nodeKinds?: Record<string, SimNodeKind>;
  /** Resolved voltage for every detected supply rail (supports Multi-VDD e.g. VDD_1V8=1.8V, VDD_3V3=3.3V) */
  supplyVoltages?: Record<string, number>;
  /** True when the layout contains multiple distinct supply domain voltages */
  isMultiVdd?: boolean;
}

export interface QuickSimTechThresholds {
  /** NMOS threshold voltage Vthn (V), e.g. 0.425V for Sky130 */
  vthN?: number;
  /** PMOS threshold voltage magnitude |Vthp| (V), e.g. 0.455V for Sky130 */
  vthP?: number;
}

const STANDARD_SUPPLY_NAMES = new Set([
  'VDD',
  'VCC',
  'AVDD',
  'DVDD',
  'VDDA',
  'VDDD',
  'VDDIO',
  'VDD_IO',
  'VDD_CORE',
  'VPWR',
  'VPP',
  'VDDH',
  'VDDL',
  'VCCA',
  'VCCD',
  'VCCIO',
]);

/**
 * Recognizes standard & multi-domain supply rails (VDD, AVDD, VDDIO, VDD_3V3, VDD_1V8, VDD5V, VCC_3.3V, etc.)
 * and extracts any explicit domain voltage encoded in the rail label.
 */
export function parseSupplyRailVoltage(
  name: string,
  defaultVdd: number
): { isSupply: boolean; voltage: number; isExplicitVoltage: boolean } {
  const clean = name.trim().replace(/!+$/, '').toUpperCase();
  if (!clean) {
    return { isSupply: false, voltage: defaultVdd, isExplicitVoltage: false };
  }
  if (STANDARD_SUPPLY_NAMES.has(clean)) {
    return { isSupply: true, voltage: defaultVdd, isExplicitVoltage: false };
  }

  // Match explicit voltage encoded on supply prefix: VDD_3V3, VDD1V8, VDD_3.3V, VCC_5V, AVDD_1V2, VDDIO_3V3, VDD33
  const m = clean.match(
    /^(?:A|D)?(?:VDD|VCC|VPWR|VDDIO|VDDA|VDDD)[_-]?(?:(\d+)[V.](\d+)V?|(\d+)V|(09|11|12|15|18|25|33|50))$/
  );
  if (!m) {
    return { isSupply: false, voltage: defaultVdd, isExplicitVoltage: false };
  }

  let parsed = defaultVdd;
  if (m[1] !== undefined && m[2] !== undefined) {
    parsed = Number(`${m[1]}.${m[2]}`);
  } else if (m[3] !== undefined) {
    parsed = Number(m[3]);
  } else if (m[4] !== undefined) {
    parsed = Number(m[4]) / 10;
  }

  if (!Number.isFinite(parsed) || parsed < 0.2 || parsed > 24) {
    return { isSupply: true, voltage: defaultVdd, isExplicitVoltage: false };
  }
  return { isSupply: true, voltage: Number(parsed.toFixed(2)), isExplicitVoltage: true };
}

export function isSupplyRailName(name: string): boolean {
  return parseSupplyRailVoltage(name, 1.8).isSupply;
}

/**
 * Evaluates steady-state CMOS logic/DC voltages for the extracted MOSFET + passive resistor network
 * given input pin states (0 or vdd), using Bryant switch-level connected-component
 * reachability + exact KCL resistive relaxation for voltage dividers, pull-up/down resistors,
 * Multi-VDD supply domains, and contended/ratioed paths. Capacitors act as ideal open circuits in steady-state DC.
 * Handles arbitrary deep multi-stage logic (e.g. 4-bit Ripple-Carry RISC ALU & full-chip ASICs)
 * without series-stack deadlocks!
 */
export function simulateCmosDc(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  inputHighMap: Record<string, boolean>,
  vdd = 5.0,
  passives: ExtractedPassive[] = [],
  thresholds?: QuickSimTechThresholds
): SimResult {
  const voltages: Record<string, number> = {};
  const drivenNodes = new Set<string>();
  const allNetNames: string[] = [];
  const supplyVoltages: Record<string, number> = {};

  const vthN =
    thresholds?.vthN !== undefined && Number.isFinite(thresholds.vthN) && thresholds.vthN > 0.05
      ? Math.abs(thresholds.vthN)
      : vdd * 0.35;
  const vthP =
    thresholds?.vthP !== undefined && Number.isFinite(thresholds.vthP) && thresholds.vthP > 0.05
      ? Math.abs(thresholds.vthP)
      : vdd * 0.35;

  for (const n of nets) {
    allNetNames.push(n.name);
    const supplyInfo = parseSupplyRailVoltage(n.name, vdd);
    if (n.isGround || n.name === '0') {
      voltages[n.name] = 0;
      drivenNodes.add(n.name);
    } else if (n.isSupply || supplyInfo.isSupply) {
      const railV = supplyInfo.isSupply ? supplyInfo.voltage : vdd;
      voltages[n.name] = railV;
      supplyVoltages[n.name] = railV;
      drivenNodes.add(n.name);
    } else if (n.name in inputHighMap) {
      voltages[n.name] = inputHighMap[n.name] ? vdd : 0;
      drivenNodes.add(n.name);
    } else {
      voltages[n.name] = vdd / 2;
    }
  }

  const distinctSupplyVs = Array.from(
    new Set(Object.values(supplyVoltages).map((v) => Number(v.toFixed(2))))
  );
  const isMultiVdd = distinctSupplyVs.length > 1;
  const minSupplyV = distinctSupplyVs.length > 0 ? Math.min(...distinctSupplyVs) : vdd;

  const mosfetStates: Record<string, 'ON' | 'OFF'> = {};

  // Pre-compute effective channel conductance in Siemens (min-size NMOS ~1.6mS => ~600 Ohm)
  // so physical resistors (e.g. 1k..100k Ohm) ratio naturally with MOSFET switches & dividers!
  const mosG = mosfets.map((m) => {
    const wOverL = Math.max(0.5, m.wLambda / Math.max(1, m.lLambda));
    const mobilityFactor = m.type === 'nmos' ? 2.2 : 1.0;
    return wOverL * mobilityFactor * 2.5e-4;
  });

  // Pre-extract DC resistive edges from extracted passives (capacitors are open in steady-state DC)
  const resistorEdges: Array<{ a: string; b: string; g: number }> = [];
  for (const p of passives) {
    if (p.kind !== 'res' || !p.netA || !p.netB || p.netA === p.netB) continue;
    const rOhms = Math.max(1, Number.isFinite(p.valueSi) && p.valueSi > 0 ? p.valueSi : 1000);
    resistorEdges.push({ a: p.netA, b: p.netB, g: 1 / rOhms });
  }

  let finalNodeKinds: Record<string, SimNodeKind> = {};

  // Outer switch-level gate-propagation iterations (deep enough for 4-bit+ ripple-carry ALUs)
  const MAX_OUTER_ITERS = 48;
  for (let iter = 0; iter < MAX_OUTER_ITERS; iter++) {
    const prevVoltages: Record<string, number> = { ...voltages };
    // 1. Evaluate MOSFET switch states from current gate/channel potentials using real PDK Vth
    const adj = new Map<string, Array<{ to: string; g: number; isRes: boolean }>>();
    const addEdge = (a: string, b: string, g: number, isRes: boolean) => {
      let la = adj.get(a);
      if (!la) {
        la = [];
        adj.set(a, la);
      }
      la.push({ to: b, g, isRes });
    };

    for (const re of resistorEdges) {
      addEdge(re.a, re.b, re.g, true);
      addEdge(re.b, re.a, re.g, true);
    }

    for (let i = 0; i < mosfets.length; i++) {
      const m = mosfets[i];
      const vg = voltages[m.gateNet] ?? vdd / 2;
      const vs = voltages[m.sourceNet] ?? vdd / 2;
      const vd = voltages[m.drainNet] ?? vdd / 2;

      let isOn = false;
      if (m.type === 'nmos') {
        // Conducts when Vgs > Vthn relative to lower S/D terminal
        isOn = vg - Math.min(vs, vd) > vthN;
      } else {
        // Conducts when Vsg > |Vthp| relative to higher S/D terminal
        isOn = Math.max(vs, vd) - vg > vthP;
      }
      mosfetStates[m.id] = isOn ? 'ON' : 'OFF';
      if (isOn && m.sourceNet !== m.drainNet) {
        addEdge(m.sourceNet, m.drainNet, mosG[i], false);
        addEdge(m.drainNet, m.sourceNet, mosG[i], false);
      }
    }

    // 2. Partition conducting graph into connected components (Bryant switch-level + KCL resistive islands)
    const visited = new Set<string>();
    const nodeKinds: Record<string, SimNodeKind> = {};
    for (const u of allNetNames) {
      nodeKinds[u] = drivenNodes.has(u) ? 'digital' : 'float';
    }

    let maxDelta = 0;

    for (const startNet of allNetNames) {
      if (visited.has(startNet) || !adj.has(startNet)) continue;

      const compNodes: string[] = [];
      const queue: string[] = [startNet];
      visited.add(startNet);
      let minDrivenV = Infinity;
      let maxDrivenV = -Infinity;
      let compHasResistor = false;

      for (let q = 0; q < queue.length; q++) {
        const u = queue[q];
        compNodes.push(u);
        if (drivenNodes.has(u)) {
          const vu = voltages[u];
          if (vu < minDrivenV) minDrivenV = vu;
          if (vu > maxDrivenV) maxDrivenV = vu;
        }
        const edges = adj.get(u);
        if (!edges) continue;
        for (const e of edges) {
          if (e.isRes) compHasResistor = true;
          if (!visited.has(e.to)) {
            visited.add(e.to);
            queue.push(e.to);
          }
        }
      }

      if (minDrivenV === Infinity) {
        // Floating island (no path to any driven supply/input) — preserve previous voltage
        continue;
      }

      if (Math.abs(maxDrivenV - minDrivenV) < 1e-4) {
        // Single-rail driven island (pure pull-up to VDD/VDD_x OR pure pull-down to GND, including series stacks!)
        const targetV = Number(minDrivenV.toFixed(2));
        for (const u of compNodes) {
          if (!drivenNodes.has(u)) {
            voltages[u] = targetV;
          }
          nodeKinds[u] = 'digital';
        }
      } else {
        // Multi-rail resistive divider OR contended/ratioed island: solve exact linear KCL
        const KCL_ITERS = 48;
        for (let k = 0; k < KCL_ITERS; k++) {
          for (const u of compNodes) {
            if (drivenNodes.has(u)) continue;
            const edges = adj.get(u);
            if (!edges || edges.length === 0) continue;
            let sumGV = 0;
            let sumG = 0;
            for (const e of edges) {
              sumGV += e.g * (voltages[e.to] ?? vdd / 2);
              sumG += e.g;
            }
            if (sumG > 0) {
              const nextV = sumGV / sumG;
              voltages[u] = k === KCL_ITERS - 1 ? Number(nextV.toFixed(2)) : nextV;
            }
          }
        }
        const refHi = Math.min(vdd, minSupplyV) * 0.68;
        const refLo = Math.min(vdd, minSupplyV) * 0.32;
        for (const u of compNodes) {
          if (drivenNodes.has(u)) {
            nodeKinds[u] = 'digital';
            continue;
          }
          const vu = voltages[u] ?? vdd / 2;
          if (vu >= refHi || vu <= refLo) {
            nodeKinds[u] = 'digital';
          } else {
            nodeKinds[u] = compHasResistor ? 'analog' : 'contend';
          }
        }
      }
    }

    finalNodeKinds = nodeKinds;

    for (const u of allNetNames) {
      const d = Math.abs((voltages[u] ?? 0) - (prevVoltages[u] ?? 0));
      if (d > maxDelta) maxDelta = d;
    }

    if (iter >= 3 && maxDelta < 0.01) {
      break;
    }
  }

  return {
    nodeVoltages: voltages,
    mosfetStates,
    nodeKinds: finalNodeKinds,
    supplyVoltages,
    isMultiVdd,
  };
}
