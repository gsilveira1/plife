import type { WhatsappMessageStatus } from '@personallife/contracts';

/** The instance of a tenant number on a channel, with the token that opens only this instance. */
export interface ChannelInstance {
  instanceName: string;
  token: string;
}

export interface SentMessage {
  /** The message id of WhatsApp. */
  messageId: string;
  status: WhatsappMessageStatus;
}

/**
 * The port for the delivery of a message (map #1, issue #9). `EvolutionClient` is the channel of the tenant
 * numbers. The platform number gets a second channel (Meta Cloud API) in a later slice.
 */
export interface WhatsappChannel {
  sendText(instance: ChannelInstance, to: string, text: string): Promise<SentMessage>;
}
