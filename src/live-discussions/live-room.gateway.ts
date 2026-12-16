import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

// Kept in sync with main.ts's enableCors() origins, like the inbox gateway.
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://kentexa.com',
  'https://www.kentexa.com',
  'https://staging.kentexa.com',
  'https://bishoo-frontend.onrender.com',
  'capacitor://localhost',
  'http://localhost',
  'ionic://localhost',
];

/**
 * Live discussion rooms (owner approved 2026-12-14): how many people are watching a room, and a
 * "new comment" signal so open rooms refresh. Public and anonymous, and carries no content:
 * the room still reads its comments over the normal, permission-checked REST call.
 */
@WebSocketGateway({ namespace: '/live', cors: { origin: ALLOWED_ORIGINS, credentials: true } })
export class LiveRoomGateway {
  @WebSocketServer() server: Server;

  private room(postId: number): string {
    return `live:${postId}`;
  }

  private postIdOf(body: { postId?: unknown } | undefined): number | null {
    const id = Number(body?.postId);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  @SubscribeMessage('join')
  async join(@MessageBody() body: { postId?: number }, @ConnectedSocket() client: Socket): Promise<void> {
    const postId = this.postIdOf(body);
    if (!postId) return;
    for (const r of client.rooms) if (r.startsWith('live:')) client.leave(r);
    await client.join(this.room(postId));
    await this.announcePresence(postId);
  }

  @SubscribeMessage('leave')
  async leave(@MessageBody() body: { postId?: number }, @ConnectedSocket() client: Socket): Promise<void> {
    const postId = this.postIdOf(body);
    if (!postId) return;
    await client.leave(this.room(postId));
    await this.announcePresence(postId);
  }

  /** Someone closing the page leaves the room: count again once they are gone. */
  handleConnection(client: Socket): void {
    client.on('disconnecting', () => {
      for (const r of client.rooms) {
        if (!r.startsWith('live:')) continue;
        const postId = Number(r.slice(5));
        setTimeout(() => { this.announcePresence(postId).catch(() => undefined); }, 50);
      }
    });
  }

  private async announcePresence(postId: number): Promise<void> {
    if (!this.server) return;
    const watching = await this.server.in(this.room(postId)).fetchSockets();
    this.server.to(this.room(postId)).emit('presence', { postId, count: watching.length });
  }

  /** Called after a comment is saved. */
  /** Tells everyone in the room that its cover, summary, score or status changed; they reload it. */
  announceDetails(postId: number): void {
    if (!this.server || !postId) return;
    this.server.to(this.room(postId)).emit('details', { postId });
  }

  announceComment(postId: number): void {
    if (!this.server || !postId) return;
    this.server.to(this.room(postId)).emit('comment', { postId });
  }
}
