export function createReceiverGate() {
  let generation = 0;
  return {
    receiver<T>(receive: (value: T) => void): (value: T) => void {
      const issued = generation;
      return (value) => {
        if (issued === generation) receive(value);
      };
    },
    close() {
      generation += 1;
    },
  };
}
