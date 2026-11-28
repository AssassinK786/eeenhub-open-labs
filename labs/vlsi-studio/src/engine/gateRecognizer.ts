import { ExtractedMosfet } from '../types/vlsi';

export interface GateMosfetInput {
  id: string;
  type: 'pmos' | 'nmos';
  gateNet: string;
  drainNet: string;
  sourceNet: string;
}

export interface RecognizedGate<T extends GateMosfetInput = ExtractedMosfet> {
  id: string;
  kind: 'INV' | 'NAND2' | 'NOR2';
  inputs: string[];
  output: string;
  mosfets: T[];
  level: number;
}

export type ChipArchKind = 'alu4_risc' | 'soc_pad_ring' | 'ring_osc' | 'generic';

export interface GateRecognitionResult<T extends GateMosfetInput = ExtractedMosfet> {
  gates: RecognizedGate<T>[];
  unmatchedMosfets: T[];
  archKind: ChipArchKind;
  maxLevel: number;
}

function isSupply(name: string): boolean {
  const u = name.trim().toUpperCase();
  return u === 'VDD' || u === 'VDD!' || u === 'VCC' || u === 'VCC!';
}

function isGround(name: string): boolean {
  const u = name.trim().toUpperCase();
  return u === '0' || u === 'GND' || u === 'GND!' || u === 'VSS' || u === 'VSS!';
}

function otherEnd(m: GateMosfetInput, net: string): string {
  return m.drainNet === net ? m.sourceNet : m.drainNet;
}

/**
 * Automatically recognizes standard static CMOS gates (INV, NAND2, NOR2)
 * directly from raw extracted physical silicon MOSFETs, and computes
 * topological left-to-right logic levels for clean non-overlapping schematics!
 */
export function recognizeCmosGates<T extends GateMosfetInput = ExtractedMosfet>(
  mosfets: T[]
): GateRecognitionResult<T> {
  const used = new Set<string>();
  const gates: RecognizedGate<T>[] = [];

  // Map every non-power net to PMOS & NMOS whose drain/source touches it
  const pmosByNet = new Map<string, T[]>();
  const nmosByNet = new Map<string, T[]>();
  const allNets = new Set<string>();

  for (const m of mosfets) {
    allNets.add(m.drainNet);
    allNets.add(m.sourceNet);
    allNets.add(m.gateNet);
    const map = m.type === 'pmos' ? pmosByNet : nmosByNet;
    for (const end of [m.drainNet, m.sourceNet]) {
      if (isSupply(end) || isGround(end)) continue;
      const arr = map.get(end) || [];
      arr.push(m);
      map.set(end, arr);
    }
  }

  let gIdx = 1;

  for (const outNet of allNets) {
    if (isSupply(outNet) || isGround(outNet)) continue;
    const pTouches = (pmosByNet.get(outNet) || []).filter((m) => !used.has(m.id));
    const nTouches = (nmosByNet.get(outNet) || []).filter((m) => !used.has(m.id));

    if (pTouches.length === 0 || nTouches.length === 0) continue;

    // 1. Check INV: 1 PMOS (VDD <-> outNet, gate A) + 1 NMOS (GND <-> outNet, gate A)
    const pVdd = pTouches.filter((m) => isSupply(otherEnd(m, outNet)));
    const nGnd = nTouches.filter((m) => isGround(otherEnd(m, outNet)));

    if (pVdd.length === 1 && nGnd.length === 1 && pVdd[0].gateNet === nGnd[0].gateNet) {
      const p = pVdd[0];
      const n = nGnd[0];
      used.add(p.id);
      used.add(n.id);
      gates.push({
        id: `U${gIdx++}`,
        kind: 'INV',
        inputs: [p.gateNet],
        output: outNet,
        mosfets: [p, n],
        level: 0,
      });
      continue;
    }

    // 2. Check NAND2: 2 parallel PMOS (VDD <-> outNet, gates A, B) + 2 series NMOS (outNet <-> mid <-> GND)
    if (pVdd.length === 2 && nTouches.length === 1) {
      const p1 = pVdd[0];
      const p2 = pVdd[1];
      const nTop = nTouches[0];
      const midNet = otherEnd(nTop, outNet);
      if (!isGround(midNet) && !isSupply(midNet)) {
        const midNmos = (nmosByNet.get(midNet) || []).filter(
          (m) => !used.has(m.id) && m.id !== nTop.id && isGround(otherEnd(m, midNet))
        );
        if (midNmos.length === 1) {
          const nBot = midNmos[0];
          const pGates = [p1.gateNet, p2.gateNet].sort().join('|');
          const nGates = [nTop.gateNet, nBot.gateNet].sort().join('|');
          if (pGates === nGates) {
            used.add(p1.id);
            used.add(p2.id);
            used.add(nTop.id);
            used.add(nBot.id);
            gates.push({
              id: `U${gIdx++}`,
              kind: 'NAND2',
              inputs: [nBot.gateNet, nTop.gateNet],
              output: outNet,
              mosfets: [p1, p2, nBot, nTop],
              level: 0,
            });
            continue;
          }
        }
      }
    }

    // 3. Check NOR2: 2 parallel NMOS (GND <-> outNet, gates A, B) + 2 series PMOS (VDD <-> mid <-> outNet)
    if (nGnd.length === 2 && pTouches.length === 1) {
      const n1 = nGnd[0];
      const n2 = nGnd[1];
      const pBot = pTouches[0];
      const midNet = otherEnd(pBot, outNet);
      if (!isSupply(midNet) && !isGround(midNet)) {
        const midPmos = (pmosByNet.get(midNet) || []).filter(
          (m) => !used.has(m.id) && m.id !== pBot.id && isSupply(otherEnd(m, midNet))
        );
        if (midPmos.length === 1) {
          const pTop = midPmos[0];
          const pGates = [pTop.gateNet, pBot.gateNet].sort().join('|');
          const nGates = [n1.gateNet, n2.gateNet].sort().join('|');
          if (pGates === nGates) {
            used.add(pTop.id);
            used.add(pBot.id);
            used.add(n1.id);
            used.add(n2.id);
            gates.push({
              id: `U${gIdx++}`,
              kind: 'NOR2',
              inputs: [pTop.gateNet, pBot.gateNet],
              output: outNet,
              mosfets: [pTop, pBot, n1, n2],
              level: 0,
            });
            continue;
          }
        }
      }
    }
  }

  // Compute topological logic depth levels (cycle-safe iterative relaxation!)
  const driverOf = new Map<string, RecognizedGate<T>>();
  for (const g of gates) {
    driverOf.set(g.output, g);
  }
  const maxDepthCap = Math.max(12, Math.min(32, gates.length));
  for (let pass = 0; pass < maxDepthCap; pass++) {
    let changed = false;
    for (const g of gates) {
      let nextLvl = 0;
      for (const inp of g.inputs) {
        const drv = driverOf.get(inp);
        if (drv && drv.id !== g.id) {
          nextLvl = Math.max(nextLvl, Math.min(maxDepthCap, drv.level + 1));
        }
      }
      if (nextLvl > g.level && nextLvl <= maxDepthCap) {
        g.level = nextLvl;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Sort gates cleanly by level, then output net name
  gates.sort((a, b) => a.level - b.level || a.output.localeCompare(b.output));
  const maxLevel = gates.reduce((m, g) => Math.max(m, g.level), 0);
  const unmatchedMosfets = mosfets.filter((m) => !used.has(m.id));

  // Detect iconic chip architecture signatures
  const upperNets = new Set(Array.from(allNets).map((n) => n.toUpperCase()));
  let archKind: ChipArchKind = 'generic';
  if (
    upperNets.has('A0') &&
    upperNets.has('A3') &&
    upperNets.has('B3') &&
    upperNets.has('Y3') &&
    upperNets.has('OP0') &&
    upperNets.has('OP1') &&
    upperNets.has('COUT') &&
    upperNets.has('ZERO')
  ) {
    archKind = 'alu4_risc';
  } else if (
    upperNets.has('A0') &&
    upperNets.has('A1') &&
    upperNets.has('B1') &&
    upperNets.has('Y1') &&
    upperNets.has('OP0') &&
    upperNets.has('OP1') &&
    upperNets.has('CLK_IN') &&
    upperNets.has('CLK_OUT')
  ) {
    archKind = 'soc_pad_ring';
  } else if (
    gates.length >= 3 &&
    unmatchedMosfets.length === 0 &&
    gates.every((g) => g.kind === 'INV')
  ) {
    const outs = new Set(gates.map((g) => g.output));
    if (gates.every((g) => outs.has(g.inputs[0]))) {
      archKind = 'ring_osc';
    }
  }

  return { gates, unmatchedMosfets, archKind, maxLevel };
}
