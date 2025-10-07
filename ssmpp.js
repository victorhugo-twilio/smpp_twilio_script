// npm i smpp
const smpp = require('smpp');

// === CONFIG ===
const SMPP_URL = 'smpps://smpp.twilio.com:3550'; // TLS
const SYSTEM_ID = '';        // preencha
const PASSWORD  = '';        // preencha
const DEST_ADDR = '';        // E.164 ou conforme seu contrato
// const SOURCE_ADDR = '';    // opcional, se necessário pelo seu cenário

// Helpers
function codeName(status) {
    if (status === 0) return 'ESME_ROK (0x00000000)';
    const hex = '0x' + status.toString(16).padStart(8, '0');
    const name = smpp.errors?.[status] || 'UNKNOWN_ERROR';
    return `${name} (${hex})`;
}

function logPdu(prefix, pdu) {
    console.log(`${prefix}:`, {
        command: pdu?.command,
        command_status: pdu?.command_status,
        status_name: codeName(pdu?.command_status ?? -1),
        sequence_number: pdu?.sequence_number,
        // message_id aparece em submit_sm_resp OK
        message_id: pdu?.message_id
    });
}

// === SESSION ===
const session = smpp.connect({ url: SMPP_URL, debug: true });

// Eventos de rede / sessão
session.on('connect', () => {
    console.log('[SMPP] Socket conectado ao host');
});

session.on('error', (err) => {
    console.error('[SMPP] ERRO de sessão:', err?.message || err);
});

session.on('close', () => {
    console.warn('[SMPP] Conexão fechada');
});

session.on('timeout', () => {
    console.error('[SMPP] Sessão expirou (timeout)');
});

// Log bruto de PDUs (útil para depuração)
session.on('pdu', (pdu) => {
    // Atenção: isso loga tudo. Comente se ficar verboso demais.
    console.log('[SMPP] PDU recebido:', pdu.command, 'status=', codeName(pdu.command_status ?? 0));
});

// Timeout de BIND para não ficar pendurado
const BIND_TIMEOUT_MS = 15000;
let bindTimeout;

session.on('connect', () => {
    // Faz o bind como transceiver
    bindTimeout = setTimeout(() => {
        console.error(`[SMPP] Bind não respondeu em ${BIND_TIMEOUT_MS}ms`);
        try { session.close(); } catch {}
    }, BIND_TIMEOUT_MS);

    session.bind_transceiver({
        system_id: SYSTEM_ID,
        password: PASSWORD,
        // TON/NPI – ajuste conforme seu contrato de numeração
        addr_ton: 2,  // 0=unknown, 1=international, 2=national, etc.
        addr_npi: 1   // 1=ISDN(E163/E164)
    }, (pdu) => {
        clearTimeout(bindTimeout);

        if (!pdu) {
            console.error('[SMPP] Bind sem resposta (pdu indefinido)');
            try { session.close(); } catch {}
            return;
        }

        if (pdu.command_status === 0) {
            console.log('[SMPP] Bind OK:', codeName(pdu.command_status));
            enviarMensagem();
        } else {
            console.error('[SMPP] Bind FALHOU:', codeName(pdu.command_status));
            logPdu('[SMPP] bind_transceiver_resp', pdu);
            try { session.close(); } catch {}
        }
    });
});

// Envia submit_sm e trata respostas/erros
function enviarMensagem() {
    const submit = {
        destination_addr: DEST_ADDR,
        short_message: 'Teste do SMS Twilio via SMPP!',
        // Se precisar fixar remetente:
        // source_addr: SOURCE_ADDR,
        // source_addr_ton: 1,
        // source_addr_npi: 1,
    };

    // Timeout de envio
    const SUBMIT_TIMEOUT_MS = 15000;
    let submitTimer = setTimeout(() => {
        console.error(`[SMPP] submit_sm não respondeu em ${SUBMIT_TIMEOUT_MS}ms`);
        try { session.close(); } catch {}
    }, SUBMIT_TIMEOUT_MS);

    session.submit_sm(submit, (pdu) => {
        clearTimeout(submitTimer);

        if (!pdu) {
            console.error('[SMPP] submit_sm: resposta indefinida');
            try { session.close(); } catch {}
            return;
        }

        if (pdu.command_status === 0) {
            console.log('[SMPP] Mensagem enviada com SUCESSO');
            logPdu('[SMPP] submit_sm_resp', pdu);
        } else {
            console.error('[SMPP] Erro ao enviar mensagem:', codeName(pdu.command_status));
            logPdu('[SMPP] submit_sm_resp', pdu);
        }

        // fecha a sessão após a resposta (opcional)
        try { session.unbind(); } catch {}
    });
}

// Opcional: trate o unbind/fechamento limpo
session.on('unbind', () => {
    console.log('[SMPP] Unbind solicitado pelo peer');
    session.close();
});

session.on('unbind_resp', () => {
    console.log('[SMPP] Unbind respondido; fechando sessão');
    session.close();
});
