export const machineSize = { vcpu: 2, memoryMib: 6144, diskMb: 8000 };

export const stopMachine = async (container: Container) => {
  if (container.running) {
    await container.destroy();
  }
};
