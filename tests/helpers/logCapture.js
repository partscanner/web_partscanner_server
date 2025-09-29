/**
 * Log capture utility for testing
 * Captures winston/pino logs during test execution
 */

const originalConsole = console.log;
const originalWarn = console.warn;
const originalError = console.error;

class LogCapture {
  constructor() {
    this.logs = [];
    this.isCapturing = false;
  }

  start() {
    this.logs = [];
    this.isCapturing = true;
    
    // Capture console logs
    console.log = (...args) => {
      if (this.isCapturing) {
        this.logs.push({ level: 'info', args, timestamp: Date.now() });
      }
      originalConsole(...args);
    };
    
    console.warn = (...args) => {
      if (this.isCapturing) {
        this.logs.push({ level: 'warn', args, timestamp: Date.now() });
      }
      originalWarn(...args);
    };
    
    console.error = (...args) => {
      if (this.isCapturing) {
        this.logs.push({ level: 'error', args, timestamp: Date.now() });
      }
      originalError(...args);
    };
  }

  stop() {
    this.isCapturing = false;
    console.log = originalConsole;
    console.warn = originalWarn;
    console.error = originalError;
  }

  getLogs(level = null) {
    if (level) {
      return this.logs.filter(log => log.level === level);
    }
    return this.logs;
  }

  findLog(searchText) {
    return this.logs.find(log => {
      const logText = log.args.join(' ');
      return logText.includes(searchText);
    });
  }

  findLogs(searchText) {
    return this.logs.filter(log => {
      const logText = log.args.join(' ');
      return logText.includes(searchText);
    });
  }

  clear() {
    this.logs = [];
  }

  getLogText() {
    return this.logs.map(log => `[${log.level.toUpperCase()}] ${log.args.join(' ')}`).join('\n');
  }
}

module.exports = { LogCapture };
