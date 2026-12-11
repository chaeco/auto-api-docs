import { jest } from '@jest/globals'
import { createLogger } from '../log'

describe('createLogger', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('forwards every level to onLog and ignores `logging`', () => {
    const messages: string[] = []
    const log = createLogger((level, message) => messages.push(`${level}:${message}`), false)
    log('info', 'a')
    log('warn', 'b')
    log('error', 'c')
    expect(messages).toEqual(['info:a', 'warn:b', 'error:c'])
  })

  it('routes to the matching console method by default', () => {
    const info = jest.spyOn(console, 'log').mockImplementation(() => {})
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})

    const log = createLogger(undefined, true)
    log('info', 'i')
    log('warn', 'w')
    log('error', 'e')

    expect(info).toHaveBeenCalledWith('i')
    expect(warn).toHaveBeenCalledWith('w')
    expect(error).toHaveBeenCalledWith('e')
  })

  it('is silent when logging is disabled', () => {
    const info = jest.spyOn(console, 'log').mockImplementation(() => {})
    const log = createLogger(undefined, false)
    log('info', 'i')
    expect(info).not.toHaveBeenCalled()
  })
})
