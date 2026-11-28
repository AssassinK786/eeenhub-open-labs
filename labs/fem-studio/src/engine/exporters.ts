import { FemMesh, FemScene, FemSolution, FieldDisplayKey, LineSamplePoint } from '../types/fem';
import { FIELD_META, getScalarArray } from './femSolvers';

/**
 * Generates an industry-standard Legacy ASCII VTK (.vtk) Unstructured Grid file
 * that opens directly in ParaView, VisIt, or PyVista with all computed nodal scalars & vectors!
 */
export function buildVtkExport(
  title: string,
  mesh: FemMesh,
  sol: FemSolution,
  activeModeIdx = 0
): string {
  const nC = mesh.numCornerNodes;
  const nT = mesh.numTris;
  const lines: string[] = [
    '# vtk DataFile Version 3.0',
    `EEENHUB FEM Studio v1.0 - ${title.replace(/\s+/g, ' ').slice(0, 120)}`,
    'ASCII',
    'DATASET UNSTRUCTURED_GRID',
    `POINTS ${nC} double`,
  ];

  for (let i = 0; i < nC; i++) {
    lines.push(`${mesh.x[i].toExponential(6)} ${mesh.y[i].toExponential(6)} 0.0`);
  }

  lines.push(`CELLS ${nT} ${nT * 4}`);
  for (let t = 0; t < nT; t++) {
    lines.push(
      `3 ${mesh.triCorners[t * 3]} ${mesh.triCorners[t * 3 + 1]} ${mesh.triCorners[t * 3 + 2]}`
    );
  }

  lines.push(`CELL_TYPES ${nT}`);
  for (let t = 0; t < nT; t++) {
    lines.push('5'); // VTK_TRIANGLE
  }

  lines.push(`POINT_DATA ${nC}`);

  // Export all available scalar fields
  const scalarKeys = Object.keys(sol.scalars) as FieldDisplayKey[];
  for (const key of scalarKeys) {
    const arr = getScalarArray(sol, key, activeModeIdx);
    if (!arr || arr.length < nC) continue;
    lines.push(`SCALARS ${key} double 1`);
    lines.push('LOOKUP_TABLE default');
    for (let i = 0; i < nC; i++) {
      lines.push(arr[i].toExponential(6));
    }
  }

  // Export vector field if present
  if (sol.vectorField && sol.vectorField.vx.length >= nC) {
    lines.push(`VECTORS ${sol.vectorField.label}_vector double`);
    for (let i = 0; i < nC; i++) {
      lines.push(
        `${sol.vectorField.vx[i].toExponential(6)} ${sol.vectorField.vy[i].toExponential(6)} 0.0`
      );
    }
  } else if (sol.physics === 'modal' && sol.modes && sol.modes[activeModeIdx]) {
    const mode = sol.modes[activeModeIdx];
    lines.push(`VECTORS mode_${mode.modeIndex}_shape double`);
    for (let i = 0; i < nC; i++) {
      lines.push(`${mode.ux[i].toExponential(6)} ${mode.uy[i].toExponential(6)} 0.0`);
    }
  }

  return lines.join('\n') + '\n';
}

export function buildLineCutCsv(
  samples: LineSamplePoint[],
  unit: string,
  fieldKey: FieldDisplayKey
): string {
  const meta = FIELD_META[fieldKey];
  const rows = [`s_${unit},x_${unit},y_${unit},${fieldKey}_${meta.unit}`];
  for (const pt of samples) {
    if (!pt.valid || !Number.isFinite(pt.value)) continue;
    rows.push(
      `${pt.s.toFixed(5)},${pt.x.toFixed(5)},${pt.y.toFixed(5)},${pt.value.toExponential(6)}`
    );
  }
  return rows.join('\n') + '\n';
}

export function buildLabReportMarkdown(
  title: string,
  scene: FemScene,
  mesh: FemMesh,
  sol: FemSolution
): string {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const lines: string[] = [
    `# EEENHUB FEM Studio — Multiphysics Simulation Report`,
    '',
    `- **Lab / Model:** ${title}`,
    `- **Physics Module:** \`${scene.physics}\` (${mesh.order} Conforming Delaunay FEM)`,
    `- **Domain:** ${scene.width} × ${scene.height} ${scene.unit} (Thickness: ${(scene.thicknessM * 1e3).toFixed(3)} mm)`,
    `- **Mesh:** ${mesh.stats.numTris} triangles, ${mesh.stats.numNodes} nodes (${sol.dofs} DOFs), min angle ${mesh.stats.minAngleDeg.toFixed(1)}°, mean quality ${mesh.stats.meanQuality.toFixed(3)}`,
    `- **Linear Solver:** ${sol.solverUsed} (${sol.solveTimeMs.toFixed(1)} ms)`,
    `- **Generated:** ${now} UTC · EEENHUB Open Web Labs (Istanbul Bilgi University, Apache-2.0)`,
    '',
    '## Computed Engineering Metrics',
    '',
    '| Quantity | Value | Unit |',
    '|---|---:|---|',
    ...sol.metrics.map((m) => `| ${m.labelEn} | ${m.value} | ${m.unit} |`),
    '',
  ];

  if (sol.modes && sol.modes.length > 0) {
    lines.push('## Modal Eigenfrequencies', '', '| Mode | Frequency (Hz) | Angular ω (rad/s) |', '|---:|---:|---:|');
    for (const m of sol.modes) {
      lines.push(`| Mode ${m.modeIndex} | ${m.frequencyHz.toFixed(2)} | ${m.omega.toFixed(1)} |`);
    }
    lines.push('');
  }

  if (scene.analyticalNoteEn) {
    lines.push('## Analytical Reference Verification', '', `> ${scene.analyticalNoteEn}`, '');
  }

  lines.push(
    '---',
    '*Educational AI-assisted open-source finite-element simulator (`https://eeenhub.com/fem/`). For critical safety or production design, validate results against certified engineering standards and domain experts.*'
  );

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
