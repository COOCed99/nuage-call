/**
 * Shared normalization helper for IVR node configs
 * Used by storage, validation, and all persistence paths to ensure consistency
 */
export function normalizeIvrNodeConfig(nodeType: string, config: Record<string, any>): Record<string, any> {
  if (nodeType === 'menu') {
    // Coerce to number and validate numDigits
    const numDigits = typeof config.numDigits === 'number' 
      ? config.numDigits 
      : parseInt(String(config.numDigits || '0'), 10);
    
    // Coerce to number and validate timeout
    const timeout = typeof config.timeout === 'number' 
      ? config.timeout 
      : parseInt(String(config.timeout || '0'), 10);
    
    return {
      ...config,
      numDigits: (numDigits && numDigits >= 1) ? numDigits : 1,
      timeout: (timeout && timeout >= 1) ? timeout : 5,
    };
  }
  return config;
}
