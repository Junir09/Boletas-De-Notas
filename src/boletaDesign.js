export const BOLETA_DESIGN_STORAGE_KEY = 'boletaDesign';

export const DEFAULT_BOLETA_DESIGN = {
  accentColor: '#263746',
  headerLabel: 'REPORTE INFORMATIVO INSTITUCIONAL',
  showWatermark: true,
  watermarkImageDataUrl: '',
  showLogo: true,
  showInstitutionName: true,
  showSchoolLevel: true,
  showModularCode: true,
  showInternalCodes: true,
  showIssueDate: true,
  showDirectorSignature: true,
  showFooter: true
};

export function readBoletaDesign() {
  const saved = JSON.parse(localStorage.getItem(BOLETA_DESIGN_STORAGE_KEY) || '{}');
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('El diseño guardado de la boleta no tiene un formato válido.');
  }

  const design = { ...DEFAULT_BOLETA_DESIGN, ...saved };
  if (!Object.prototype.hasOwnProperty.call(saved, 'showWatermark')) {
    design.showWatermark = typeof saved.showInstitutionName === 'boolean'
      ? saved.showInstitutionName
      : DEFAULT_BOLETA_DESIGN.showWatermark;
  }
  if (typeof design.watermarkImageDataUrl !== 'string'
    || (design.watermarkImageDataUrl && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(design.watermarkImageDataUrl))) {
    throw new Error('La imagen de marca de agua guardada no tiene un formato PNG válido.');
  }
  if (!/^#[0-9a-f]{6}$/i.test(design.accentColor)) {
    design.accentColor = DEFAULT_BOLETA_DESIGN.accentColor;
  }
  if (typeof design.headerLabel !== 'string') {
    design.headerLabel = DEFAULT_BOLETA_DESIGN.headerLabel;
  }
  Object.keys(DEFAULT_BOLETA_DESIGN)
    .filter((key) => key.startsWith('show'))
    .forEach((key) => {
      if (typeof design[key] !== 'boolean') design[key] = DEFAULT_BOLETA_DESIGN[key];
    });

  return design;
}
