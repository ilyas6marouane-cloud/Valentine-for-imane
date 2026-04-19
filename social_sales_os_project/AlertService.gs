// ============================================================
// AlertService.gs
// Monitoring + alerting pour SocialSalesOS
// Compatible GAS 100% — pas de PropertiesService counters
// (race condition risk avec concurrent triggers)
// ============================================================

const AlertConfig = Object.freeze({
  sheetName: 'METRICS',
  headers: Object.freeze([
    'Timestamp',
    'TenantKey',
    'Processed',
    'Success',
    'Failed',
    'Retried',
    'NotRetryable',
    'DurationMs',
  ]),
  // Seuil d'alerte: si error rate > X% dans un batch → email
  errorRateThreshold: 0.5,
  // Email destinataire — mettez votre email ici
  alertEmail: '', // ex: 'admin@monsite.com'
  // Max rows à garder dans METRICS (pour éviter sheet trop grande)
  maxMetricsRows: 5000,
});

// ============================================================
// API publique — appelée depuis Worker
// ============================================================

const AlertService = Object.freeze({

  /**
   * Enregistre les stats d'un batch Worker dans la sheet METRICS.
   * Si error rate dépasse le seuil → envoie email d'alerte.
   *
   * @param {Object} ss          - Spreadsheet object
   * @param {Object} batchStats  - { tenantKey, processed, success, failed, retried, notRetryable, durationMs }
   */
  recordBatch: function (ss, batchStats) {
    if (!ss || !batchStats) return;

    try {
      const sheet = ensureMetricsSheet_(ss);
      appendMetricsRow_(sheet, batchStats);
      trimMetricsSheet_(sheet);
    } catch (err) {
      // Jamais bloquer le worker pour un problème de metrics
      console.error('AlertService.recordBatch error:', err.message);
    }

    // Alerte séparée — même si sheet échoue
    try {
      maybeAlert_(batchStats);
    } catch (err) {
      console.error('AlertService.maybeAlert error:', err.message);
    }
  },

  /**
   * Alerte immédiate pour erreur critique (ex: worker crash total,
   * API externe down, etc.)
   *
   * @param {string} stage     - ex: 'worker.commit_error'
   * @param {string} tenantKey
   * @param {string} errorMsg
   */
  alertCritical: function (stage, tenantKey, errorMsg) {
    if (!AlertConfig.alertEmail) return;

    try {
      const subject = '[SocialSalesOS] CRITIQUE: ' + stage + ' — ' + tenantKey;
      const body = [
        'Heure: ' + new Date().toISOString(),
        'Tenant: ' + tenantKey,
        'Stage: ' + stage,
        'Erreur: ' + errorMsg,
        '',
        'Verifiez la sheet QUEUE + logs.',
      ].join('\n');

      MailApp.sendEmail({
        to: AlertConfig.alertEmail,
        subject: subject,
        body: body,
      });
    } catch (err) {
      console.error('AlertService.alertCritical sendEmail error:', err.message);
    }
  },
});

// ============================================================
// Fonctions internes
// ============================================================

function ensureMetricsSheet_(ss) {
  let sheet = ss.getSheetByName(AlertConfig.sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(AlertConfig.sheetName);
    sheet
      .getRange(1, 1, 1, AlertConfig.headers.length)
      .setValues([AlertConfig.headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function appendMetricsRow_(sheet, stats) {
  sheet.appendRow([
    new Date(),
    stats.tenantKey || '',
    stats.processed || 0,
    stats.success || 0,
    stats.failed || 0,
    stats.retried || 0,
    stats.notRetryable || 0,
    stats.durationMs || 0,
  ]);
}

function trimMetricsSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  const maxRows = AlertConfig.maxMetricsRows + 1; // +1 pour header
  if (lastRow > maxRows) {
    // Supprime les anciennes lignes (après le header)
    const rowsToDelete = lastRow - maxRows;
    sheet.deleteRows(2, rowsToDelete);
  }
}

function maybeAlert_(stats) {
  if (!AlertConfig.alertEmail) return;

  const processed = stats.processed || 0;
  if (processed === 0) return;

  const failed = stats.failed || 0;
  const errorRate = failed / processed;

  if (errorRate < AlertConfig.errorRateThreshold) return;

  const subject = [
    '[SocialSalesOS] Alerte: Taux d\'erreur eleve —',
    stats.tenantKey || 'default',
  ].join(' ');

  const body = [
    'Heure: ' + new Date().toISOString(),
    'Tenant: ' + (stats.tenantKey || 'default'),
    '',
    'Batch stats:',
    '  Processed : ' + processed,
    '  Success   : ' + (stats.success || 0),
    '  Failed    : ' + failed,
    '  Retried   : ' + (stats.retried || 0),
    '  Rejected  : ' + (stats.notRetryable || 0),
    '  Duration  : ' + (stats.durationMs || 0) + 'ms',
    '',
    'Taux d\'erreur: ' + Math.round(errorRate * 100) + '%',
    '(Seuil: ' + Math.round(AlertConfig.errorRateThreshold * 100) + '%)',
    '',
    'Verifiez la sheet QUEUE pour les messages FAILED_FINAL.',
  ].join('\n');

  MailApp.sendEmail({
    to: AlertConfig.alertEmail,
    subject: subject,
    body: body,
  });
}
