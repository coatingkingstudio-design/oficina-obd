"use strict";

const BLE_UART_SERVICES = [
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb"
];

class BleSerialPort {
  static async request() {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_UART_SERVICES
    });
    return new BleSerialPort(device);
  }

  constructor(device) {
    this.device = device;
  }

  async open() {
    try {
      const server = await this.device.gatt.connect();
      for (const uuid of BLE_UART_SERVICES) {
        let service;
        try {
          service = await server.getPrimaryService(uuid);
        } catch (error) {
          if (error.name !== "NotFoundError") throw error;
          continue;
        }
        const channels = await service.getCharacteristics();
        this.input = channels.find(channel => channel.properties.notify || channel.properties.indicate);
        this.output = channels.find(channel => channel.properties.write || channel.properties.writeWithoutResponse);
        if (this.input && this.output) break;
      }
      if (!this.input || !this.output) throw new Error("Este adaptador não expõe um serviço serial BLE compatível.");
      this.readable = new ReadableStream({
        start: controller => { this.controller = controller; },
        cancel: () => { this.controller = undefined; }
      });
      this.writable = new WritableStream({ write: bytes => this.output.properties.write ?
        this.output.writeValueWithResponse(bytes) : this.output.writeValueWithoutResponse(bytes) });
      this.receive = event => {
        const value = event.target.value;
        this.controller?.enqueue(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
      };
      this.disconnected = () => {
        this.stopReceiving(new Error("O adaptador Bluetooth foi desconectado."));
        this.onDisconnect?.();
      };
      this.input.addEventListener("characteristicvaluechanged", this.receive);
      this.device.addEventListener("gattserverdisconnected", this.disconnected);
      await this.input.startNotifications();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  stopReceiving(error) {
    this.input?.removeEventListener("characteristicvaluechanged", this.receive);
    if (error) this.controller?.error(error);
    this.controller = undefined;
  }

  interrupt() {
    if (this.disconnected) this.device.removeEventListener("gattserverdisconnected", this.disconnected);
    this.stopReceiving();
    if (this.device.gatt.connected) this.device.gatt.disconnect();
  }

  async close() {
    this.interrupt();
  }
}
