export class ModalLayerStack<T> {
  private readonly entries: T[] = [];

  push(token: T): void {
    this.entries.push(token);
  }

  remove(token: T): void {
    const index = this.entries.indexOf(token);
    if (index !== -1) this.entries.splice(index, 1);
  }

  isTop(token: T): boolean {
    return this.entries.length > 0 && this.entries[this.entries.length - 1] === token;
  }

  get size(): number {
    return this.entries.length;
  }
}

export const modalLayerStack = new ModalLayerStack<symbol>();

export function isAnyModalOpen(): boolean {
  return modalLayerStack.size > 0;
}
