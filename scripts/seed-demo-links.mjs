import { readFile } from 'node:fs/promises';
import { openDatabase } from '../backend/database.js';
import { analyzeContent, applyKnowledge, validateReport } from '../backend/analysis.js';
import { evaluateKnowledge } from '../backend/knowledge.js';

// Solo incorpora las tres simulaciones marcadas seed:true; nunca visita enlaces.
// Los UUID estables permiten repetir el comando sin duplicar reportes.
const examples = JSON.parse(await readFile(new URL('../examples/test-links.json', import.meta.url), 'utf8'));
const database = openDatabase(process.env.DATABASE_PATH?.trim() || 'data/nexus.sqlite');
try {
  const before = database.stats();
  for (const example of examples.filter(item => item.seed)) {
    if (example.category !== 'simulado' || !new URL(example.url).hostname.endsWith('.invalid')) {
      throw new Error('Los datos precargados deben ser simulaciones con dominio .invalid.');
    }
    const report = database.createReport(validateReport({
      type: 'enlace', medium: 'otro', requestId: example.requestId,
      description: example.description, content: example.url,
    }));
    if (report.reviewStatus !== 'aprobado') database.reviewReport(report.id, 'aprobado');
    if (report.status !== 'cerrado') database.updateReport(report.id, 'cerrado');
  }
  const after = database.stats();
  console.log(`Reportes de prueba nuevos: ${after.reports.total - before.reports.total}. Señales nuevas: ${after.knowledge.total - before.knowledge.total}.`);
  console.table(examples.map(example => {
    const body = { type: 'enlace', content: example.url };
    const analysis = applyKnowledge(analyzeContent(body), evaluateKnowledge(body, database));
    return { caso: example.id, coincidenciasBD: analysis.knowledge.matches.length,
      resultadoActual: analysis.risk, esperadoInicial: example.expectedRisk };
  }));
  console.log('Los demás enlaces no se guardan. La comprobación no crea historial de análisis ni consume IA.');
} finally { database.close(); }
