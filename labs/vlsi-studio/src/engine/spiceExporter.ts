import {
  ExtractionResult,
  Language,
  LayerId,
  LayoutBox,
  LayoutLabel,
  SpiceExportOptions,
  TechFile,
} from '../types/vlsi';
import { LAYER_ORDER } from '../data/defaultTech';
import { APP_VERSION } from '../data/releaseNotes';

export function generateSpiceNetlist(
  extraction: ExtractionResult,
  tech: TechFile,
  options: SpiceExportOptions,
  lang: Language = 'en'
): string {
  const lines: string[] = [];
  const cellName = (options.cellName || 'CMOS_CELL').replace(/\s+/g, '_');

  lines.push(`* ====================================================================`);
  const extractedPassives = extraction.passives ?? [];
  if (lang === 'en') {
    lines.push(
      `* VLSI Studio v${APP_VERSION} (by Baykal Sarıoğlu) — Extracted SPICE Netlist`
    );
    lines.push(`* Simulator  : Standard SPICE / ngspice compatible`);
    lines.push(`* Cell Name  : ${cellName}`);
    lines.push(`* Technology : ${tech.name} (1λ = ${tech.lambdaUm} µm)`);
    lines.push(
      `* Extracted  : ${extraction.mosfets.length} MOSFET(s)${extractedPassives.length > 0 ? `, ${extractedPassives.length} R/C Passive(s)` : ''}, ${extraction.nets.length} Electrical Node(s)`
    );
  } else {
    lines.push(
      `* VLSI Studio v${APP_VERSION} (Baykal Sarıoğlu) — Otomatik Çıkarılan SPICE Netlist`
    );
    lines.push(`* Simülatör  : Standart SPICE / ngspice uyumlu`);
    lines.push(`* Hücre Adı  : ${cellName}`);
    lines.push(`* Teknoloji  : ${tech.name} (1λ = ${tech.lambdaUm} µm)`);
    lines.push(
      `* Özütlenen  : ${extraction.mosfets.length} MOSFET${extractedPassives.length > 0 ? `, ${extractedPassives.length} R/C Pasif` : ''}, ${extraction.nets.length} Düğüm (Net)`
    );
  }
  lines.push(`* ====================================================================`);
  lines.push(``);

  if (options.useScaleOption) {
    lines.push(
      lang === 'en'
        ? `* Lambda scaling enabled (1 unit = ${tech.lambdaUm}u)`
        : `* Lambda ölçekleme aktif (1 birimin fiziksel karşılığı: ${tech.lambdaUm}u)`
    );
    lines.push(`.option scale=${tech.lambdaUm}u`);
    lines.push(``);
  }

  const portNets = extraction.nets
    .filter((n) => n.isLabeled)
    .map((n) => n.name);

  if (options.asSubckt) {
    const portStr = portNets.length > 0 ? portNets.join(' ') : 'VDD 0';
    lines.push(`.subckt ${cellName} ${portStr}`);
    lines.push(``);
  }

  lines.push(
    lang === 'en'
      ? `* --- Transistors (MOSFETs: Drain Gate Source Bulk Model) ---`
      : `* --- Transistörler (MOSFETs: Drain Gate Source Bulk Model) ---`
  );
  if (extraction.mosfets.length === 0) {
    lines.push(
      lang === 'en'
        ? `* [Warning] No Poly + Diffusion overlap (MOSFET) found in layout.`
        : `* [Uyarı] Çizimde henüz Poly + Diffusion kesişimi (MOSFET) bulunamadı.`
    );
  } else {
    for (const m of extraction.mosfets) {
      lines.push(
        `* ${m.id} (${m.type.toUpperCase()}): W=${m.wLambda}λ (${m.wUm}µm), L=${m.lLambda}λ (${m.lUm}µm) | AD=${m.adLambda2}λ², AS=${m.asLambda2}λ², PD=${m.pdLambda}λ, PS=${m.psLambda}λ`
      );
      if (m.warnings.length > 0) {
        for (const w of m.warnings) {
          lines.push(`* [DRC WARNING] ${w}`);
        }
      }

      let mosLine = `${m.id} ${m.drainNet} ${m.gateNet} ${m.sourceNet} ${m.bulkNet} ${m.modelName}`;
      if (options.useScaleOption) {
        mosLine += ` L=${m.lLambda} W=${m.wLambda}`;
        if (options.includeAreaPerim) {
          mosLine += ` AD=${m.adLambda2} AS=${m.asLambda2} PD=${m.pdLambda} PS=${m.psLambda}`;
        }
      } else {
        mosLine += ` L=${m.lUm}u W=${m.wUm}u`;
        if (options.includeAreaPerim) {
          mosLine += ` AD=${m.adUm2}p AS=${m.asUm2}p PD=${m.pdUm}u PS=${m.psUm}u`;
        }
      }
      lines.push(mosLine);
    }
  }

  if (extractedPassives.length > 0) {
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- Physical On-Chip Passives (Poly Resistors, MIM & MOM Capacitors) ---`
        : `* --- Yonga İçi Fiziksel Pasifler (Poly Dirençler, MIM ve MOM Kapasitörler) ---`
    );
    for (const p of extractedPassives) {
      const modelNote = p.pdkModel ? ` ; ${p.pdkModel}` : '';
      lines.push(`${p.id} ${p.netA} ${p.netB} ${p.valueText}${modelNote}`);
    }
  }

  if (options.includeParasiticCaps) {
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- Node Parasitic Capacitances (to Substrate / GND) ---`
        : `* --- Düğüm Parazitik Kapasitansları (Substrat / Toprağa Karşı) ---`
    );
    let cIdx = 1;
    for (const net of extraction.nets) {
      if (net.isGround) continue;
      if (net.totalCapFf >= options.minParasiticCapFf) {
        lines.push(
          lang === 'en'
            ? `Cpar_${cIdx++} ${net.name} 0 ${net.totalCapFf.toFixed(3)}fF ; Interconnect capacitance`
            : `Cpar_${cIdx++} ${net.name} 0 ${net.totalCapFf.toFixed(3)}fF ; Katman ara bağlantı kapasitansı`
        );
      }
    }
    if (cIdx === 1) {
      lines.push(
        lang === 'en'
          ? `* (No parasitic capacitance above threshold ${options.minParasiticCapFf}fF)`
          : `* (Eşik değer ${options.minParasiticCapFf}fF üzerinde parazitik kapasitans yok)`
      );
    }
  }

  if (options.asSubckt) {
    lines.push(``);
    lines.push(`.ends ${cellName}`);
  }

  if (options.useIncludeDirective) {
    const prmFile = tech.prmFileName || 'sky130.prm';
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- External Technology Model File (${prmFile}) ---`
        : `* --- Harici Teknoloji Model Dosyası (${prmFile}) ---`
    );
    lines.push(`.include "${prmFile}"`);
  } else if (options.includeModelCards) {
    lines.push(``);
    if (tech.rawSpiceModels) {
      lines.push(tech.rawSpiceModels.trim());
    } else {
      const nm = tech.models.nmos;
      const pm = tech.models.pmos;
      lines.push(
        lang === 'en'
          ? `* --- Technology SPICE Model Cards (${tech.processNode}) ---`
          : `* --- Teknoloji SPICE Model Kartları (${tech.processNode}) ---`
      );
      lines.push(
        `.model ${nm.modelName} NMOS (LEVEL=${nm.level} VTO=${nm.vto} KP=${nm.kp} GAMMA=${nm.gamma} PHI=${nm.phi} LAMBDA=${nm.lambda} TOX=${nm.tox} CJ=${nm.cj} CJSW=${nm.cjsw} CGSO=${nm.cgso} CGDO=${nm.cgdo})`
      );
      lines.push(
        `.model ${pm.modelName} PMOS (LEVEL=${pm.level} VTO=${pm.vto} KP=${pm.kp} GAMMA=${pm.gamma} PHI=${pm.phi} LAMBDA=${pm.lambda} TOX=${pm.tox} CJ=${pm.cj} CJSW=${pm.cjsw} CGSO=${pm.cgso} CGDO=${pm.cgdo})`
      );
    }
  }

  if (options.includeTestbench) {
    lines.push(``);
    lines.push(
      lang === 'en'
        ? `* --- Simulation Testbench Stimuli (Standard SPICE / ngspice) ---`
        : `* --- Örnek Simülasyon Testbench (Standart SPICE / ngspice) ---`
    );
    lines.push(`Vdd VDD 0 DC ${options.vddVoltage}`);

    const inputNets = extraction.nets.filter(
      (n) =>
        n.isLabeled &&
        !n.isGround &&
        !n.isSupply &&
        !n.name.includes(':') &&
        !['OUT', 'Y', 'Z', 'Q', 'OUT_N'].includes(n.name.toUpperCase())
    );

    if (inputNets.length > 0) {
      inputNets.forEach((inNet, idx) => {
        const periodNs = (idx + 1) * 20;
        const pulseW = periodNs / 2;
        lines.push(
          `V_${inNet.name} ${inNet.name} 0 PULSE(0 ${options.vddVoltage} 2n 0.2n 0.2n ${pulseW}n ${periodNs}n)`
        );
      });
    } else {
      lines.push(
        `* V_in IN 0 PULSE(0 ${options.vddVoltage} 2n 0.2n 0.2n 10n 20n)`
      );
    }

    lines.push(`.tran 0.05n 45n`);
    lines.push(`* .dc V_${inputNets[0]?.name || 'IN'} 0 ${options.vddVoltage} 0.05`);
  }

  lines.push(``);
  lines.push(`.end`);
  return lines.join('\n');
}

export function exportMagicMagFile(
  boxes: LayoutBox[],
  labels: LayoutLabel[],
  _tech: TechFile
): string {
  const lines: string[] = [
    `magic`,
    `tech scmos`,
    `timestamp ${Math.floor(Date.now() / 1000)}`,
  ];

  const orderedLayers = Array.from(
    new Set<LayerId>([...LAYER_ORDER, ...Object.keys(_tech.layers || {}), ...boxes.map((b) => b.layer)])
  );
  for (const layerId of orderedLayers) {
    const lBoxes = boxes.filter((b) => b.layer === layerId);
    if (lBoxes.length === 0) continue;
    lines.push(`<< ${layerId} >>`);
    for (const b of lBoxes) {
      const x1 = Math.min(b.x1, b.x2);
      const y1 = Math.min(b.y1, b.y2);
      const x2 = Math.max(b.x1, b.x2);
      const y2 = Math.max(b.y1, b.y2);
      lines.push(`rect ${x1} ${y1} ${x2} ${y2}`);
    }
  }

  if (labels.length > 0) {
    lines.push(`<< labels >>`);
    for (const lbl of labels) {
      lines.push(
        `rlabel ${lbl.layer} ${lbl.x} ${lbl.y} ${lbl.x} ${lbl.y} 1 ${lbl.text}`
      );
    }
  }

  lines.push(`<< end >>`);
  return lines.join('\n');
}

export function importMagicMagFile(
  magText: string,
  tech: TechFile
): { boxes: LayoutBox[]; labels: LayoutLabel[] } {
  const boxes: LayoutBox[] = [];
  const labels: LayoutLabel[] = [];

  const aliasMap = new Map<string, LayerId>();
  for (const layerId of Object.keys(tech.layers || {})) {
    aliasMap.set(layerId.toLowerCase(), layerId);
    const lDef = tech.layers[layerId];
    if (lDef?.pdkLayerName) {
      aliasMap.set(lDef.pdkLayerName.toLowerCase(), layerId);
    }
    for (const alias of lDef?.magicAliases || []) {
      aliasMap.set(alias.toLowerCase(), layerId);
    }
  }

  let currentSection = '';
  const lines = magText.split(/\r?\n/);
  let idCount = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const secMatch = line.match(/^<<\s*([^\s>]+)\s*>>$/);
    if (secMatch) {
      currentSection = secMatch[1].toLowerCase();
      continue;
    }

    if (currentSection === 'end') break;

    const tokens = line.split(/\s+/);
    if (tokens[0] === 'rect' && tokens.length >= 5) {
      const x1 = parseInt(tokens[1], 10);
      const y1 = parseInt(tokens[2], 10);
      const x2 = parseInt(tokens[3], 10);
      const y2 = parseInt(tokens[4], 10);
      if (!isNaN(x1) && !isNaN(y1) && !isNaN(x2) && !isNaN(y2)) {
        if (currentSection === 'ntransistor' || currentSection === 'nfet') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'ndiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
        } else if (currentSection === 'ptransistor' || currentSection === 'pfet') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'pdiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
        } else if (currentSection === 'ndcontact' || currentSection === 'ndc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'ndiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else if (currentSection === 'pdcontact' || currentSection === 'pdc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'pdiff', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else if (currentSection === 'polycontact' || currentSection === 'pc') {
          boxes.push({ id: `mag-${idCount++}`, layer: 'poly', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'metal1', x1, y1, x2, y2 });
          boxes.push({ id: `mag-${idCount++}`, layer: 'contact', x1, y1, x2, y2 });
        } else {
          const mapped = aliasMap.get(currentSection);
          if (mapped) {
            boxes.push({ id: `mag-${idCount++}`, layer: mapped, x1, y1, x2, y2 });
          }
        }
      }
    } else if (currentSection === 'labels' && tokens[0] === 'rlabel' && tokens.length >= 8) {
      const rawLayer = tokens[1].toLowerCase();
      const x1 = parseInt(tokens[2], 10);
      const y1 = parseInt(tokens[3], 10);
      const text = tokens.slice(7).join(' ');
      const mapped = aliasMap.get(rawLayer) || 'metal1';
      if (!isNaN(x1) && !isNaN(y1) && text) {
        labels.push({
          id: `lbl-${idCount++}`,
          layer: mapped,
          x: x1,
          y: y1,
          text,
        });
      }
    }
  }

  return { boxes, labels };
}
