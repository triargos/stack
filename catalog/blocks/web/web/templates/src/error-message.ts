import { Schema } from "effect"
import { HttpApiClientError } from "effect/http-api"

const isClientError = Schema.is(HttpApiClientError.HttpApiClientError)

export const getErrorMessage = (error: { readonly message: string }) =>
  isClientError(error)
    ? "The server did not answer as expected, and this could not be completed. Please try again in a moment."
    : error.message
