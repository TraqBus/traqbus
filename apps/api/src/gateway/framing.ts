// Splits a raw TCP byte stream into AIS-140 text packets. Packets start with '$' and end with
// '*' followed by an optional checksum, or with a line break. TCP may split or merge packets
// arbitrarily, so bytes are buffered per connection. Garbage before '$' is discarded and an
// over-long packet is dropped, so a misbehaving device cannot grow memory without bound.
export const MAX_PACKET = 2048;

export class PacketFramer {
  #buffer = '';
  dropped = 0;

  push(chunk: string): string[] {
    this.#buffer += chunk;
    const packets: string[] = [];
    for (;;) {
      const start = this.#buffer.indexOf('$');
      if (start < 0) {
        this.#buffer = '';
        break;
      }
      if (start > 0) this.#buffer = this.#buffer.slice(start);
      // A packet ends at '*' (+ up to 8 checksum chars, ended by the next '$' or a line break) or at a line break.
      const end = this.#findEnd();
      if (end < 0) {
        if (this.#buffer.length > MAX_PACKET) {
          this.#buffer = this.#buffer.slice(1); // skip this '$' and resync on the next one
          this.dropped++;
          continue;
        }
        break;
      }
      const packet = this.#buffer.slice(0, end.valueOf()).trim();
      this.#buffer = this.#buffer.slice(end);
      if (packet.length > MAX_PACKET) this.dropped++;
      else if (packet.length > 1) packets.push(packet);
    }
    return packets;
  }

  #findEnd(): number {
    const b = this.#buffer;
    for (let i = 1; i < b.length; i++) {
      const c = b[i];
      if (c === '\n' || c === '\r') return i;
      if (c === '$') return i; // next packet started without a terminator
      if (c === '*') {
        // Consume the checksum: characters up to a line break or the next '$'.
        let j = i + 1;
        while (j < b.length && j - i <= 9 && b[j] !== '$' && b[j] !== '\n' && b[j] !== '\r') j++;
        if (j < b.length || j - i > 9) return j;
        return -1; // checksum may still be arriving
      }
    }
    return -1;
  }
}
