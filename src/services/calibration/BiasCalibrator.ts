// ============================================================
// EWMA Bias Calibrator
// Adjusts forecast temperatures based on historical forecast vs. actual errors
// ============================================================

import { config } from '../../config';
import logger from '../../utils/logger';
import { getCityCalibration, upsertCityCalibration } from '../../database';
import { CITIES } from '../../config/cities';
import {
  ForecastResult,
  CalibratedForecast,
  CityCalibration,
  ForecastSource,
} from '../../types';

// ============================================================
// Constants
// ============================================================

const DEFAULT_ALPHA = 0.15; // EWMA smoothing parameter

// ============================================================
// Public API
// ============================================================

/**
 * Apply bias correction to a forecast
 * @param forecast - Raw forecast result
 * @returns Calibrated forecast with adjusted temperature
 */
export function calibrateForecast(forecast: ForecastResult): CalibratedForecast {
  const calibration = getCityCalibration(forecast.city, forecast.source);

  // Source variance buffer: accounts for discrepancy between our data source
  // and Polymarket's settlement source (Weather Underground).
  // Applied via quadrature: finalSigma = sqrt(baseSigma^2 + sourceVar^2)
  const cityConfig = CITIES[forecast.city];
  const unit = cityConfig?.unit || 'C';
  const sourceVariance = unit === 'F'
    ? config.risk.sourceVarianceF
    : config.risk.sourceVarianceC;

  // If no calibration data exists yet, apply source variance to raw sigma
  if (!calibration) {
    const rawSigma = forecast.sigma;
    const calibratedSigma = Math.sqrt(rawSigma * rawSigma + sourceVariance * sourceVariance);
    logger.debug('[calibration] No calibration data, applying source variance only', {
      city: forecast.city, source: forecast.source, rawMax: forecast.forecastMax.toFixed(1),
      rawSigma: rawSigma.toFixed(2), calibratedSigma: calibratedSigma.toFixed(2),
      sourceVariance,
    });
    return {
      ...forecast,
      rawMax: forecast.forecastMax,
      bias: 0,
      calibratedMax: forecast.forecastMax,
      calibratedSigma,
    };
  }

  // Apply bias correction
  const calibratedMax = forecast.forecastMax - calibration.rollingBias;

  // Inflate sigma based on calibration MAE (improved formula: MAE-proportional)
  // Then add source variance via quadrature
  const maeInflation = 1 + (calibration.rollingMae / forecast.sigma) * 0.3;
  const inflatedSigma = forecast.sigma * Math.min(maeInflation, 1.5);
  const calibratedSigma = Math.sqrt(inflatedSigma * inflatedSigma + sourceVariance * sourceVariance);

  logger.info('[calibration] Bias correction applied', {
    city: forecast.city, source: forecast.source,
    rawMax: forecast.forecastMax.toFixed(1), calibratedMax: calibratedMax.toFixed(1),
    bias: calibration.rollingBias.toFixed(2), mae: calibration.rollingMae.toFixed(2),
    rmse: calibration.rollingRmse.toFixed(2), samples: calibration.sampleCount,
    rawSigma: forecast.sigma.toFixed(2), calibratedSigma: calibratedSigma.toFixed(2),
    sigmaInflation: ((calibratedSigma / forecast.sigma - 1) * 100).toFixed(1) + '%',
  });

  return {
    ...forecast,
    rawMax: forecast.forecastMax,
    bias: calibration.rollingBias,
    calibratedMax,
    calibratedSigma,
    forecastMax: calibratedMax,
    sigma: calibratedSigma,
  };
}

/**
 * Update EWMA calibration stats with new observation
 * @param city - City name
 * @param source - Forecast source
 * @param forecastMax - Forecasted max temperature
 * @param actualMax - Actual observed max temperature
 */
export function updateCalibration(
  city: string,
  source: ForecastSource,
  forecastMax: number,
  actualMax: number
): void {
  const existing = getCityCalibration(city, source);
  const error = forecastMax - actualMax;
  const absError = Math.abs(error);
  const squaredError = error * error;

  if (!existing) {
    // First observation - initialize calibration
    upsertCityCalibration(city, source, {
      rollingBias: error,
      rollingMae: absError,
      rollingRmse: Math.sqrt(squaredError),
      sampleCount: 1,
      alpha: DEFAULT_ALPHA,
    });
    logger.info('[calibration][init] First observation recorded', {
      city, source, forecast: forecastMax.toFixed(1), actual: actualMax.toFixed(1),
      error: error.toFixed(2),
    });
    return;
  }

  // Update EWMA stats
  const alpha = existing.alpha;
  const newBias = alpha * error + (1 - alpha) * existing.rollingBias;
  const newMae = alpha * absError + (1 - alpha) * existing.rollingMae;
  const newMseComponent = alpha * squaredError + (1 - alpha) * (existing.rollingRmse ** 2);
  const newRmse = Math.sqrt(newMseComponent);

  upsertCityCalibration(city, source, {
    rollingBias: newBias,
    rollingMae: newMae,
    rollingRmse: newRmse,
    sampleCount: existing.sampleCount + 1,
    alpha: existing.alpha,
  });

  logger.info('[calibration][update] EWMA updated', {
    city, source, forecast: forecastMax.toFixed(1), actual: actualMax.toFixed(1),
    error: error.toFixed(2), newBias: newBias.toFixed(2), newMae: newMae.toFixed(2),
    newRmse: newRmse.toFixed(2), samples: existing.sampleCount + 1,
    prevBias: existing.rollingBias.toFixed(2), prevMae: existing.rollingMae.toFixed(2),
  });
}

/**
 * Check if calibration data is reliable (enough samples)
 * @param city - City name
 * @param source - Forecast source
 * @returns True if calibration has enough samples to be reliable
 */
export function isCalibrationReliable(city: string, source: ForecastSource): boolean {
  const calibration = getCityCalibration(city, source);
  if (!calibration) return false;

  // Seoul needs more samples due to higher variability
  const minSamples = city.toLowerCase() === 'seoul'
    ? config.risk.minCalibrationSamplesSeoul
    : config.risk.minCalibrationSamples;

  return calibration.sampleCount >= minSamples;
}

/**
 * Get calibration status summary
 * @param city - City name
 * @param source - Forecast source
 * @returns Calibration status object
 */
export function getCalibrationStatus(
  city: string,
  source: ForecastSource
): { reliable: boolean; sampleCount: number; bias: number; mae: number } {
  const calibration = getCityCalibration(city, source);

  if (!calibration) {
    return {
      reliable: false,
      sampleCount: 0,
      bias: 0,
      mae: 0,
    };
  }

  const reliable = isCalibrationReliable(city, source);

  return {
    reliable,
    sampleCount: calibration.sampleCount,
    bias: calibration.rollingBias,
    mae: calibration.rollingMae,
  };
}

// ============================================================
// Export
// ============================================================

export default {
  calibrateForecast,
  updateCalibration,
  isCalibrationReliable,
  getCalibrationStatus,
};
