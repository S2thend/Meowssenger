export function events(response: Response): AsyncGenerator<string>
export function checkResponse(response: Response): Promise<void>
export function browserFetch(url: string, options: RequestInit): Promise<Response>
