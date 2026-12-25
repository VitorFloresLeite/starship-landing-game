// Gerenciamento dos elementos nativos <dialog> (Ajuda e Relatório Técnico Pós-Voo)

export function createDialogs(callbacks = {}) {
  const helpDialog = document.getElementById('help-dialog');
  const helpCloseX = document.getElementById('help-close-x');
  const helpResumeBtn = document.getElementById('help-resume-btn');

  const reportDialog = document.getElementById('report-dialog');
  const repBadge = document.getElementById('report-badge');
  const repTitle = document.getElementById('report-title');
  const repGrade = document.getElementById('report-grade');
  const repCause = document.getElementById('report-cause');
  const repOffset = document.getElementById('rep-offset');
  const repVy = document.getElementById('rep-vy');
  const repVx = document.getElementById('rep-vx');
  const repAngle = document.getElementById('rep-angle');
  const repFuel = document.getElementById('rep-fuel');
  const repTiles = document.getElementById('rep-tiles');
  const repPeak = document.getElementById('rep-peak');
  const repTime = document.getElementById('rep-time');
  const repRecord = document.getElementById('report-record');
  const btnReportRetry = document.getElementById('btn-report-retry');
  const btnReportDemo = document.getElementById('btn-report-demo');
  const btnReportHome = document.getElementById('btn-report-home');

  function openHelp() {
    if (!helpDialog || helpDialog.open) return;
    helpDialog.showModal();
    if (callbacks.onHelpOpen) callbacks.onHelpOpen();
  }

  function closeHelp() {
    if (!helpDialog || !helpDialog.open) return;
    helpDialog.close('resume');
  }

  if (helpCloseX) helpCloseX.addEventListener('click', closeHelp);
  if (helpResumeBtn) helpResumeBtn.addEventListener('click', closeHelp);
  if (helpDialog) {
    helpDialog.addEventListener('close', () => {
      helpDialog.returnValue = '';
      if (callbacks.onHelpClose) callbacks.onHelpClose();
    });
  }

  function openReport(report, records, options = {}) {
    if (!reportDialog) return;
    const isDemo = Boolean(options.isDemo);
    const landed = report.outcome === 'LANDED';

    if (repBadge) {
      repBadge.textContent = isDemo
        ? 'DEMONSTRAÇÃO CONCLUÍDA'
        : landed
          ? 'CAPTURA CONFIRMADA'
          : 'RUD · FALHA';
      repBadge.classList.toggle('is-success', landed);
    }
    if (repTitle) {
      repTitle.textContent = report.causeTitle;
    }
    if (repGrade) {
      repGrade.hidden = !landed;
      repGrade.textContent = report.grade || 'C';
    }
    if (repCause) {
      repCause.textContent = isDemo && landed
        ? report.causeExplanation.replace('concluídos manualmente', 'concluídos pelo piloto automático')
        : report.causeExplanation;
      repCause.classList.toggle('is-success', landed);
    }

    if (repOffset) repOffset.textContent = `${report.padOffset >= 0 ? '+' : ''}${report.padOffset.toFixed(1)} m`;
    if (repVy) repVy.textContent = `${report.vy.toFixed(1)} m/s`;
    if (repVx) repVx.textContent = `${report.vx >= 0 ? '+' : ''}${report.vx.toFixed(1)} m/s`;
    if (repAngle) repAngle.textContent = `${report.angleDeg.toFixed(1)}°`;
    if (repFuel) repFuel.textContent = `${Math.round(report.fuelPct)}%`;
    if (repTiles) repTiles.textContent = `${Math.round(report.minTiles)}%`;
    if (repPeak) repPeak.textContent = `${Math.round(report.maxTemp)}°C · ${report.maxG.toFixed(1)}G`;
    if (repTime) repTime.textContent = `${report.flightTime.toFixed(1)} s`;

    if (repRecord && records) {
      if (isDemo) {
        repRecord.textContent = 'Modo demonstração — não altera seus recordes manuais.';
      } else {
        const bestTxt = records.bestGrade
          ? `Melhor: ${records.bestGrade} (±${records.bestOffset.toFixed(1)} m)`
          : 'Nenhuma captura ainda';
        repRecord.textContent = `Tentativas: ${records.attempts} · Capturas: ${records.landings} · ${bestTxt}`;
      }
    }

    if (btnReportRetry) {
      btnReportRetry.textContent = isDemo ? 'JOGAR MANUALMENTE' : 'TENTAR NOVAMENTE';
    }
    if (btnReportDemo) {
      btnReportDemo.textContent = isDemo ? 'REVER DEMO' : 'VER AUTOPILOTO';
    }

    if (!reportDialog.open) {
      reportDialog.showModal();
    }
  }

  function closeReport() {
    if (reportDialog && reportDialog.open) {
      reportDialog.close('');
    }
  }

  if (btnReportRetry) {
    btnReportRetry.addEventListener('click', () => {
      closeReport();
      if (callbacks.onRetry) callbacks.onRetry();
    });
  }

  if (btnReportDemo) {
    btnReportDemo.addEventListener('click', () => {
      closeReport();
      if (callbacks.onWatchDemo) callbacks.onWatchDemo();
    });
  }

  if (btnReportHome) {
    btnReportHome.addEventListener('click', () => {
      closeReport();
      if (callbacks.onHome) callbacks.onHome();
    });
  }

  if (reportDialog) {
    reportDialog.addEventListener('close', () => {
      reportDialog.returnValue = '';
    });
  }

  return {
    openHelp,
    closeHelp,
    openReport,
    closeReport,
    isAnyOpen: () => Boolean((helpDialog && helpDialog.open) || (reportDialog && reportDialog.open)),
  };
}
