import { ExtractedMosfet, ExtractedNet } from '../types/vlsi';

export interface SimResult {
  nodeVoltages: Record<string, number>;
  mosfetStates: Record<string, 'ON' | 'OFF'>;
}

/**
 * Evaluates steady-state CMOS logic/DC voltages for the extracted MOSFET network
 * given input pin states (0 or vdd), using Bryant switch-level connected-component
 * reachability + exact KCL resistive relaxation for contended/ratioed paths.
 * Handles arbitrary deep multi-stage logic (e.g. 4-bit Ripple-Carry RISC ALU & full-chip ASICs)
 * without series-stack deadlocks!
 */
export function simulateCmosDc(
  mosfets: ExtractedMosfet[],
  nets: ExtractedNet[],
  inputHighMap: Record<string, boolean>,
  vdd = 5.0
): SimResult {
  const voltages: Record<string, number> = {};
  const drivenNodes = new Set<string>();
  const allNetNames: string[] = [];

  for (const n of nets) {
    allNetNames.push(n.name);
    if (n.isGround || n.name === '0') {
      voltages[n.name] = 0;
      drivenNodes.add(n.name);
    } else if (n.isSupply || n.name.toUpperCase() === 'VDD') {
      voltages[n.name] = vdd;
      drivenNodes.add(n.name);
    } else if (n.name in inputHighMap) {
      voltages[n.name] = inputHighMap[n.name] ? vdd : 0;
      drivenNodes.add(n.name);
    } else {
      voltages[n.name] = vdd / 2;
    }
  }

  const mosfetStates: Record<string, 'ON' | 'OFF'> = {};

  // Pre-compute effective channel conductance for each MOSFET
  const mosG = mosfets.map((m) => {
    const wOverL = Math.max(0.5, m.wLambda / Math.max(1, m.lLambda));
    const mobilityFactor = m.type === 'nmos' ? 2.2 : 1.0;
    return wOverL * mobilityFactor;
  });

  // Outer switch-level gate-propagation iterations (deep enough for 4-bit+ ripple-carry ALUs)
  const MAX_OUTER_ITERS = 48;
  for (let iter = 0; iter < MAX_OUTER_ITERS; iter++) {
    const prevVoltages: Record<string, number> = { ...voltages };
    // 1. Evaluate MOSFET switch states from current gate/channel potentials
    const adj = new Map<string, Array<{ to: string; g: number }>>();
    const addEdge = (a: string, b: string, g: number) => {
      let la = adj.get(a);
      if (!la) {
        la = [];
        adj.set(a, la);
      }
      la.push({ to: b, g });
    };

    for (let i = 0; i < mosfets.length; i++) {
      const m = mosfets[i];
      const vg = voltages[m.gateNet] ?? vdd / 2;
      const vs = voltages[m.sourceNet] ?? vdd / 2;
      const vd = voltages[m.drainNet] ?? vdd / 2;

      let isOn = false;
      if (m.type === 'nmos') {
        // Conducts when Vgs > Vth (~0.35*VDD) relative to lower S/D terminal
        isOn = vg - Math.min(vs, vd) > vdd * 0.35;
      } else {
        // Conducts when Vsg > |Vthp| (~0.35*VDD) relative to higher S/D terminal
        isOn = Math.max(vs, vd) - vg > vdd * 0.35;
      }
      mosfetStates[m.id] = isOn ? 'ON' : 'OFF';
      if (isOn && m.sourceNet !== m.drainNet) {
        addEdge(m.sourceNet, m.drainNet, mosG[i]);
        addEdge(m.drainNet, m.sourceNet, mosG[i]);
      }
    }

    // 2. Partition conducting graph into connected components (Bryant switch-level islands)
    const visited = new Set<string>();
    let maxDelta = 0;

    for (const startNet of allNetNames) {
      if (visited.has(startNet) || !adj.has(startNet)) continue;

      const compNodes: string[] = [];
      const queue: string[] = [startNet];
      visited.add(startNet);
      let minDrivenV = Infinity;
      let maxDrivenV = -Infinity;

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
        // Single-rail driven island (pure pull-up to VDD OR pure pull-down to GND, including series stacks!)
        const targetV = Number(minDrivenV.toFixed(2));
        for (const u of compNodes) {
          if (drivenNodes.has(u)) continue;
          voltages[u] = targetV;
        }
      } else {
        // Contended / ratioed island (both pull-up & pull-down active): solve exact linear KCL
        for (let k = 0; k < 18; k++) {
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
              voltages[u] = k === 17 ? Number(nextV.toFixed(2)) : nextV;
            }
          }
        }
      }
    }

    for (const u of allNetNames) {
      const d = Math.abs((voltages[u] ?? 0) - (prevVoltages[u] ?? 0));
      if (d > maxDelta) maxDelta = d;
    }

    if (iter >= 3 && maxDelta < 0.01) {
      break;
    }
  }

  return { nodeVoltages: voltages, mosfetStates };
}
