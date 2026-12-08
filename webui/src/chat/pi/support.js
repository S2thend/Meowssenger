import Ajv from 'ajv'
export { EventStream } from './event-stream.js'

const validator = new Ajv({ allErrors: true })
export function validateToolArguments(tool, call) {
  if (!validator.validate(tool.parameters, call.arguments)) {
    throw new Error(tool.name + ': ' + validator.errorsText())
  }
  return call.arguments
}
