'use strict';
const form = document.getElementById('form');
const address = document.getElementById('address');
const port = document.getElementById('port');
const button = document.getElementById('btn');
const err = document.getElementById('err');

const initialError = new URLSearchParams(location.search).get('error');
if (initialError) err.textContent = initialError;

window.desktop.getServer().then((saved) => {
  address.value = saved.address;
  port.value = saved.port;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  err.textContent = '';
  button.disabled = true;
  try {
    const result = await window.desktop.saveServer({ address: address.value, port: port.value });
    if (!result.ok) err.textContent = result.error;
  } catch {
    err.textContent = 'Не удалось сохранить адрес';
  } finally {
    button.disabled = false;
  }
});
