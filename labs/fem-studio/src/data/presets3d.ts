import { Fem3DPreset, Fem3DScene } from '../types/fem3d';

export const FEM_3D_PRESETS: Fem3DPreset[] = [
  // ==========================================================================
  // 1. 3D MEMS TORSIONAL SCANNING MICROMIRROR — MODAL VIBRATION (LIDAR / DLP)
  // ==========================================================================
  {
    id: 'mems-micromirror-modal',
    badgeEn: '3D MEMS · Optical Scanner',
    badgeTr: '3B MEMS · Optik Tarayıcı',
    titleEn: '3D MEMS Torsional Scanning Micromirror (Modal)',
    titleTr: '3B MEMS Burulmalı Tarama Mikro Aynası (Modal)',
    descriptionEn:
      'Single-crystal Silicon 3D MEMS optical micromirror (400×400×10 μm mirror plate suspended on twin 220×12×10 μm torsion flexure hinges). Computes and animates true 3D Torsional Tilt (θ ≈ 23 kHz), Out-of-Plane Piston, and Rocking eigenmodes!',
    descriptionTr:
      'Tek kristal Silisyum 3B MEMS optik tarama mikro aynası (çift 220×12×10 μm burulma menteşesiyle asılı 400×400×10 μm ayna plakası). Gerçek 3B Burulma Tarama (θ ≈ 23 kHz), Düzlem Dışı Piston ve Eğilme özmodlarını canlı canlandırır!',
    defaultField: 'mode_disp_3d',
    defaultColormap: 'turbo',
    defaultResolution: 'medium',
    scene: {
      width: 920,
      height: 440,
      depth: 10,
      unit: 'um',
      physics: 'modal3d',
      defaultMaterial: 'silicon',
      ambientConvectionH: 0,
      ambientTempC: 25,
      analyticalNoteEn:
        'St. Venant rectangular torsion bar stiffness K_θ = 2·β·G·w·t³/L (G=69.3 GPa, w=12 μm, t=10 μm, L=220 μm) predicts torsional scan frequency f_torsion = (1/2π)√(K_θ / I_mirror) ≈ 23.3 kHz!',
      analyticalNoteTr:
        'St. Venant dikdörtgen burulma çubuğu rijitliği K_θ = 2·β·G·w·t³/L (G=69.3 GPa, w=12 μm, t=10 μm, L=220 μm) burulmalı tarama frekansını f_burulma ≈ 23.3 kHz öngörür!',
      tiltProbeBox: { x0: 260, y0: 20, z0: 0, x1: 660, y1: 420, z1: 10, axis: 'x' },
      boxes: [
        { id: 'anchor-l', label: 'Left Silicon Anchor', role: 'solid', material: 'silicon', x0: 0, y0: 150, z0: 0, x1: 40, y1: 290, z1: 10 },
        { id: 'hinge-l', label: 'Left Torsion Hinge', role: 'solid', material: 'silicon', x0: 40, y0: 214, z0: 0, x1: 260, y1: 226, z1: 10 },
        { id: 'mirror-plate', label: 'Optical Mirror Plate (400×400 μm)', role: 'solid', material: 'silicon', x0: 260, y0: 20, z0: 0, x1: 660, y1: 420, z1: 10 },
        { id: 'hinge-r', label: 'Right Torsion Hinge', role: 'solid', material: 'silicon', x0: 660, y0: 214, z0: 0, x1: 880, y1: 226, z1: 10 },
        { id: 'anchor-r', label: 'Right Silicon Anchor', role: 'solid', material: 'silicon', x0: 880, y0: 150, z0: 0, x1: 920, y1: 290, z1: 10 },
      ],
      bcs: [
        { id: 'bc-anchors', label: 'Clamped Silicon Anchors (x=0, x=920)', kind: 'fixed_xyz', selector: 'x_both' },
      ],
    },
  },

  // ==========================================================================
  // 2. 3D MEMS MICROMIRROR — STATIC ELECTROSTATIC TILT TORQUE & HINGE STRESS
  // ==========================================================================
  {
    id: 'mems-micromirror-static',
    badgeEn: '3D MEMS · Electrostatic Tilt',
    badgeTr: '3B MEMS · Elektrostatik Eğim',
    titleEn: '3D MEMS Micromirror Tilt Torque & Hinge Stress',
    titleTr: '3B MEMS Mikro Ayna Burulma Torku ve Menteşe Gerilmesi',
    descriptionEn:
      'Asymmetric electrostatic drive force (−180 μN on the upper half of the Silicon mirror plate, +180 μN opposing push-pull on lower half) creates pure torsional rotation around the twin torsion beams. Extracts mechanical tilt θ, optical scan 2θ, and hinge root Von Mises stress!',
    descriptionTr:
      'Silisyum ayna plakasının üst ve alt yarılarına uygulanan zıt yönlü elektrostatik tahrik kuvvetleri (±180 μN) çift burulma menteşesi etrafında saf dönme oluşturur. Mekanik eğim açısı θ, optik tarama açısı 2θ ve menteşe kökü Von Mises gerilmesini hesaplar!',
    defaultField: 'von_mises_3d',
    defaultColormap: 'turbo',
    defaultResolution: 'medium',
    scene: {
      width: 720,
      height: 400,
      depth: 15,
      unit: 'um',
      physics: 'structural3d',
      defaultMaterial: 'silicon',
      ambientConvectionH: 0,
      ambientTempC: 25,
      analyticalNoteEn:
        'Push-pull electrostatic torque T ≈ F·d_lever ≈ 3.0×10⁻⁸ N·m twists both 16×15 μm silicon hinges, yielding exact mechanical tilt θ and optical deflection angle 2θ with peak shear stress at the hinge roots.',
      analyticalNoteTr:
        'İtme-çekme elektrostatik torku T ≈ 3.0×10⁻⁸ N·m iki 16×15 μm silisyum menteşeyi burarak mekanik θ ve optik 2θ tarama açısı ile menteşe köklerinde tepe kayma gerilmesi oluşturur.',
      tiltProbeBox: { x0: 200, y0: 40, z0: 0, x1: 520, y1: 360, z1: 15, axis: 'x' },
      boxes: [
        { id: 'anchor-l', label: 'Left Silicon Anchor', role: 'solid', material: 'silicon', x0: 0, y0: 140, z0: 0, x1: 40, y1: 260, z1: 15 },
        { id: 'hinge-l', label: 'Left Torsion Hinge', role: 'solid', material: 'silicon', x0: 40, y0: 192, z0: 0, x1: 200, y1: 208, z1: 15 },
        { id: 'mirror-plate', label: 'Optical Mirror Plate', role: 'solid', material: 'silicon', x0: 200, y0: 40, z0: 0, x1: 520, y1: 360, z1: 15 },
        { id: 'hinge-r', label: 'Right Torsion Hinge', role: 'solid', material: 'silicon', x0: 520, y0: 192, z0: 0, x1: 680, y1: 208, z1: 15 },
        { id: 'anchor-r', label: 'Right Silicon Anchor', role: 'solid', material: 'silicon', x0: 680, y0: 140, z0: 0, x1: 720, y1: 260, z1: 15 },
      ],
      bcs: [
        { id: 'bc-anchors', label: 'Clamped Anchors', kind: 'fixed_xyz', selector: 'x_both' },
        {
          id: 'bc-elec-top',
          label: 'Upper Electrode Pull (−180 μN)',
          kind: 'force',
          selector: 'custom_box',
          box: { x0: 200, y0: 220, z0: 0, x1: 520, y1: 360, z1: 15 },
          fz: -180e-6,
        },
        {
          id: 'bc-elec-bot',
          label: 'Lower Electrode Push (+180 μN)',
          kind: 'force',
          selector: 'custom_box',
          box: { x0: 200, y0: 40, z0: 0, x1: 520, y1: 180, z1: 15 },
          fz: 180e-6,
        },
      ],
    },
  },

  // ==========================================================================
  // 3. 3D MEMS AFM SILICON CANTILEVER (EXACT EULER-BERNOULLI OUT-OF-PLANE!)
  // ==========================================================================
  {
    id: 'mems-cantilever-3d',
    badgeEn: '3D MEMS · AFM Analytical',
    badgeTr: '3B MEMS · AFM Analitik',
    titleEn: '3D MEMS AFM Silicon Micro-Cantilever (Static)',
    titleTr: '3B MEMS AFM Silisyum Mikro Konsol Kiriş (Statik)',
    descriptionEn:
      'Classic 200 × 30 × 4 μm Single-Crystal Silicon Atomic Force Microscope (AFM) cantilever clamped at x = 0 with a −10 μN vertical tip contact force. H8-IM hexahedral elements match exact Euler–Bernoulli δ_z = FL³/(3EI) = 0.986 μm with zero shear locking!',
    descriptionTr:
      'x = 0 ucundan sabitlenmiş, serbest ucunda −10 μN düşey temas kuvveti taşıyan 200 × 30 × 4 μm tek kristal Silisyum AFM mikro konsol kiriş. H8-IM elemanları tam Euler–Bernoulli δ_z = FL³/(3EI) = 0.986 μm değerini kayma kilitlenmesi olmadan yakalar!',
    defaultField: 'disp_z_3d',
    defaultColormap: 'turbo',
    defaultResolution: 'medium',
    scene: {
      width: 200,
      height: 30,
      depth: 4,
      unit: 'um',
      physics: 'structural3d',
      defaultMaterial: 'silicon',
      ambientConvectionH: 0,
      ambientTempC: 25,
      analyticalNoteEn:
        'Exact Euler–Bernoulli 3D beam (E=169 GPa, b=30 μm, t=4 μm, I=bt³/12=1.6×10⁻²² m⁴): spring constant k = 3EI/L³ = 10.14 N/m, tip deflection δ_z = F/k = 0.986 μm, root stress σ_xx = 6FL/(bt²) = 25.0 MPa.',
      analyticalNoteTr:
        'Tam Euler–Bernoulli (E=169 GPa, b=30 μm, t=4 μm): yay sabiti k = 3EI/L³ = 10.14 N/m, uç sapması δ_z = 0.986 μm, kök gerilmesi σ_xx = 25.0 MPa.',
      boxes: [
        { id: 'afm-beam', label: 'Silicon AFM Beam (200×30×4 μm)', role: 'solid', material: 'silicon', x0: 0, y0: 0, z0: 0, x1: 200, y1: 30, z1: 4 },
      ],
      bcs: [
        { id: 'bc-root', label: 'Fixed Silicon Base (x=0)', kind: 'fixed_xyz', selector: 'x_min' },
        { id: 'bc-tip', label: 'AFM Tip Load (Fz = −10 μN)', kind: 'force', selector: 'x_max', fz: -10e-6 },
      ],
    },
  },

  // ==========================================================================
  // 4. 3D MEMS SILICON CANTILEVER — TRUE 3D MODAL EIGENMODES (FLAP + TORSION!)
  // ==========================================================================
  {
    id: 'mems-cantilever-modal-3d',
    badgeEn: '3D MEMS · Multi-Axis Modal',
    badgeTr: '3B MEMS · Çok Eksenli Modal',
    titleEn: '3D MEMS Cantilever Vibration Modes (Flap, Lateral & Twist)',
    titleTr: '3B MEMS Konsol Kiriş Titreşim Modları (Eğilme, Yanal & Burulma)',
    descriptionEn:
      'True 3D eigenfrequency analysis of a 200 × 30 × 4 μm Silicon MEMS cantilever! Captures ALL 3D mode families impossible in 2D: 1st Out-of-Plane Flap (~138 kHz), 2nd Flap (~866 kHz), In-Plane Lateral Sway (~1.03 MHz), and Torsional Twist!',
    descriptionTr:
      '200 × 30 × 4 μm Silisyum MEMS kirişin gerçek 3B özfrekans analizi! 2B çözücülerin göremediği tüm 3B mod ailelerini yakalar: 1. Düzlem Dışı Eğilme (~138 kHz), 2. Eğilme (~866 kHz), Yanal Salınım (~1.03 MHz) ve Burulma!',
    defaultField: 'mode_disp_3d',
    defaultColormap: 'viridis',
    defaultResolution: 'medium',
    scene: {
      width: 200,
      height: 30,
      depth: 4,
      unit: 'um',
      physics: 'modal3d',
      defaultMaterial: 'silicon',
      ambientConvectionH: 0,
      ambientTempC: 25,
      analyticalNoteEn:
        'Analytical Euler–Bernoulli fundamental out-of-plane frequency: f₁ = (1.8751² / 2π L²) √(E t² / 12 ρ) = 138.2 kHz; 2nd bending f₂ = 6.267·f₁ = 866 kHz.',
      analyticalNoteTr:
        'Analitik Euler–Bernoulli 1. düzlem dışı frekans: f₁ = (1.8751² / 2π L²) √(E t² / 12 ρ) = 138.2 kHz; 2. eğilme f₂ = 866 kHz.',
      boxes: [
        { id: 'afm-beam', label: 'Silicon MEMS Cantilever', role: 'solid', material: 'silicon', x0: 0, y0: 0, z0: 0, x1: 200, y1: 30, z1: 4 },
      ],
      bcs: [
        { id: 'bc-root', label: 'Fixed Silicon Anchor (x=0)', kind: 'fixed_xyz', selector: 'x_min' },
      ],
    },
  },

  // ==========================================================================
  // 5. 3D THERMAL CPU / POWER MODULE PIN-FIN HEATSINK (TRUE 3D CONDUCTION)
  // ==========================================================================
  {
    id: '3d-pin-fin-heatsink',
    badgeEn: '3D Thermal · Pin-Fin Array',
    badgeTr: '3B Termal · İğne Kanat Dizisi',
    titleEn: '3D Silicon Die + Copper Spreader + 3×3 Pin-Fin Heatsink',
    titleTr: '3B Silisyum Yonga + Bakır Yayıcı + 3×3 İğne Kanatlı Soğutucu',
    descriptionEn:
      'True 3D multi-material heat transfer: 15 W silicon power die beneath a copper heat spreader and a 3×3 extruded Aluminum 6061 pin-fin array cooled by 3D airflow convection (h = 65 W/m²K). Use the 3D Clip Plane slider to slice right through the hot die core!',
    descriptionTr:
      'Gerçek 3B çok malzemeli ısı transferi: bakır ısı yayıcı ve 3×3 Alüminyum 6061 iğne kanat dizisi altında 15 W silisyum güç yongası (h = 65 W/m²K). 3B Kesit Düzlemi sürgüsüyle yonga içini kesip inceleyin!',
    defaultField: 'temperature_3d',
    defaultColormap: 'inferno',
    defaultResolution: 'medium',
    scene: {
      width: 30,
      height: 30,
      depth: 22,
      unit: 'mm',
      physics: 'thermal3d',
      defaultMaterial: 'aluminum',
      ambientConvectionH: 65,
      ambientTempC: 25,
      insulateBottomZ: true,
      boxes: [
        { id: 'si-die-3d', label: 'Silicon Die (15 W)', role: 'solid', material: 'silicon', x0: 10, y0: 10, z0: 0, x1: 20, y1: 20, z1: 2, heatPowerW: 15 },
        { id: 'cu-base-3d', label: 'Copper Spreader', role: 'solid', material: 'copper', x0: 0, y0: 0, z0: 2, x1: 30, y1: 30, z1: 5 },
        // 3×3 Aluminum Pin-Fin Array
        ...[2, 12.5, 23].flatMap((x0, ix) =>
          [2, 12.5, 23].map((y0, iy) => ({
            id: `pin-${ix}-${iy}`,
            label: `Al Pin-Fin (${ix + 1},${iy + 1})`,
            role: 'solid' as const,
            material: 'aluminum' as const,
            x0,
            y0,
            z0: 5,
            x1: x0 + 5,
            y1: y0 + 5,
            z1: 22,
          }))
        ),
      ],
      bcs: [],
    },
  },

  // ==========================================================================
  // 6. 3D AEROSPACE L-BRACKET WITH COMBINED BENDING & TORSION
  // ==========================================================================
  {
    id: '3d-l-bracket-torsion',
    badgeEn: '3D Structural · Combined Load',
    badgeTr: '3B Yapısal · Bileşik Yük',
    titleEn: '3D Aluminum L-Bracket (Off-Axis Bending + Torsion)',
    titleTr: '3B Alüminyum L-Braket (Eksen Dışı Eğilme + Burulma)',
    descriptionEn:
      'True 3D machined Aluminum 6061 L-bracket clamped at the back wall with an off-axis downward corner load (−650 N) inducing combined 3D bending and twisting stress along the inner fillet root.',
    descriptionTr:
      'Arka duvarından ankastre bağlı, eksen dışı köşe yükü (−650 N) altında bileşik 3B eğilme ve burulma gerilmesine maruz kalan Alüminyum 6061 L-braket.',
    defaultField: 'von_mises_3d',
    defaultColormap: 'turbo',
    defaultResolution: 'medium',
    scene: {
      width: 60,
      height: 40,
      depth: 45,
      unit: 'mm',
      physics: 'structural3d',
      defaultMaterial: 'aluminum',
      ambientConvectionH: 0,
      ambientTempC: 25,
      boxes: [
        { id: 'back-wall', label: 'Back Flange', role: 'solid', material: 'aluminum', x0: 0, y0: 0, z0: 0, x1: 12, y1: 40, z1: 45 },
        { id: 'shelf', label: 'Cantilever Shelf', role: 'solid', material: 'aluminum', x0: 0, y0: 0, z0: 0, x1: 60, y1: 40, z1: 12 },
        { id: 'rib-cutout', label: 'Weight Relief Pocket', role: 'void', material: 'air', x0: 28, y0: 12, z0: 0, x1: 44, y1: 28, z1: 12 },
      ],
      bcs: [
        { id: 'bc-wall', label: 'Fixed Back Wall (x=0)', kind: 'fixed_xyz', selector: 'x_min' },
        {
          id: 'bc-corner-load',
          label: 'Off-Axis Corner Load (−650 N)',
          kind: 'force',
          selector: 'custom_box',
          box: { x0: 48, y0: 26, z0: 0, x1: 60, y1: 40, z1: 12 },
          fz: -650,
        },
      ],
    },
  },
];

export function clone3DScene(scene: Fem3DScene): Fem3DScene {
  return {
    ...scene,
    boxes: scene.boxes.map((b) => ({ ...b })),
    bcs: scene.bcs.map((bc) => ({ ...bc, box: bc.box ? { ...bc.box } : undefined })),
    tiltProbeBox: scene.tiltProbeBox ? { ...scene.tiltProbeBox } : undefined,
    importedMesh: scene.importedMesh
      ? {
          ...scene.importedMesh,
          positions: new Float32Array(scene.importedMesh.positions),
          bboxMin: [...scene.importedMesh.bboxMin] as [number, number, number],
          bboxMax: [...scene.importedMesh.bboxMax] as [number, number, number],
        }
      : undefined,
  };
}
