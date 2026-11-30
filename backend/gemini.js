import { AppError, instructions } from './ai-common.js';

export async function askGemini(messages, config, { fetchImpl = fetch, signal } = {}) {
  if (!config.geminiApiKey) throw new AppError(503, 'AI_NOT_CONFIGURED', 'Falta configurar la clave de Gemini en el servidor.');
  let data;
  try {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': config.geminiApiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([AbortSignal.timeout(config.timeoutMs), ...(signal ? [signal] : [])]),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: messages.map(message => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] })),
        generationConfig: { maxOutputTokens: 2048, candidateCount: 1 },
      }),
    });
    if (!response.ok) {
      if (response.status === 429) throw new AppError(503, 'AI_LIMIT', 'Gemini alcanzó su cuota o límite de solicitudes. Espera un momento o revisa la cuota de tu proyecto en Google AI Studio.');
      if ([400, 401, 403, 404].includes(response.status)) throw new AppError(503, 'AI_CONFIGURATION', 'Revisa la clave, el modelo y los permisos de Gemini en el servidor.');
      throw new AppError(502, 'AI_UNAVAILABLE', 'Gemini no pudo responder. Intenta de nuevo.');
    }
    data = await response.json();
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (['TimeoutError', 'AbortError'].includes(error.name)) throw new AppError(504, 'AI_TIMEOUT', 'La respuesta tardó demasiado o se canceló. Puedes volver a intentar.');
    throw new AppError(502, 'AI_UNAVAILABLE', 'No se pudo conectar con Gemini.');
  }
  const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : null;
  if (data?.promptFeedback?.blockReason || ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(candidate?.finishReason)) {
    throw new AppError(422, 'AI_SAFETY', 'No se pudo responder a esa consulta. Prueba una pregunta sobre cómo proteger tus cuentas o reconocer un fraude.');
  }
  if (candidate?.finishReason === 'MAX_TOKENS') throw new AppError(502, 'AI_INCOMPLETE', 'Gemini no completó la respuesta. Intenta una consulta más breve.');
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const reply = parts.filter(part => part && !part.thought && typeof part.text === 'string').map(part => part.text).join('\n').trim();
  if (candidate?.finishReason !== 'STOP' || !reply || reply.length > 8000) throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini no devolvió una respuesta utilizable. Intenta de nuevo.');
  return reply;
}
