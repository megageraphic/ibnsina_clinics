(function () {
    const API_URL = 'api/storage.ashx';
    const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('ibn_sina_iis_sync') : null;
    const listeners = [];

    function notifyAll(type, table, eventName, payload) {
        listeners.forEach(fn => {
            try { fn({ type, table, eventName, payload }); } catch (e) {}
        });
        if (bc) {
            try { bc.postMessage({ type, table, eventName, payload }); } catch (e) {}
        }
    }

    if (bc) {
        bc.onmessage = function (ev) {
            const msg = ev.data;
            if (!msg) return;
            listeners.forEach(fn => {
                try { fn(msg); } catch (e) {}
            });
        };
    }

    async function apiCall(action, method = 'GET', bodyObj = null, queryParams = '') {
        const url = `${API_URL}?action=${encodeURIComponent(action)}${queryParams ? '&' + queryParams : ''}&_t=${Date.now()}`;
        const opts = { method, headers: { 'Content-Type': 'application/json' } };
        if (bodyObj !== null) opts.body = JSON.stringify(bodyObj);
        const res = await fetch(url, opts);
        const json = await res.json();
        if (!res.ok || json.error) {
            return { data: null, error: { message: json.error || 'IIS Storage Error' } };
        }
        return { data: json.data, error: null };
    }

    function createQueryBuilder(table) {
        const state = {
            table,
            op: 'select',
            eqFilters: {},
            isNullFilters: [],
            notNullFilters: [],
            payload: null,
            returnRows: false
        };

        const builder = {
            select() {
                if (state.op !== 'select') state.returnRows = true;
                return builder;
            },
            eq(col, val) {
                state.eqFilters[col] = val;
                return builder;
            },
            is(col, val) {
                if (val === null) state.isNullFilters.push(col);
                return builder;
            },
            not(col, op, val) {
                if (op === 'is' && val === null) state.notNullFilters.push(col);
                return builder;
            },
            order() {
                return builder;
            },
            maybeSingle() {
                return execute();
            },
            single() {
                state.single = true;
                return execute();
            },
            insert(rows) {
                state.op = 'insert';
                state.payload = Array.isArray(rows) ? rows[0] : rows;
                return builder;
            },
            upsert(row) {
                state.op = 'upsert';
                state.payload = row;
                return execute();
            },
            update(updates) {
                state.op = 'update';
                state.payload = updates;
                return builder;
            },
            delete() {
                state.op = 'delete';
                return builder;
            },
            then(resolve, reject) {
                return execute().then(resolve, reject);
            }
        };

        async function execute() {
            if (state.table === 'clinic_settings') {
                if (state.op === 'select') {
                    return await apiCall('get_settings', 'GET');
                }
                if (state.op === 'upsert') {
                    const res = await apiCall('upsert_settings', 'POST', state.payload);
                    if (!res.error) notifyAll('postgres_changes', 'clinic_settings', 'UPDATE', { new: state.payload });
                    return res;
                }
            }

            if (state.table === 'clinic_bookings') {
                if (state.op === 'select') {
                    const dayParam = state.eqFilters.appointment_day ? `day=${encodeURIComponent(state.eqFilters.appointment_day)}` : '';
                    const res = await apiCall('get_bookings', 'GET', null, dayParam);
                    if (!res.error && Array.isArray(res.data)) {
                        let rows = res.data;
                        if (state.eqFilters.id) rows = rows.filter(r => r.id === state.eqFilters.id);
                        if (state.single) return { data: rows[0] || null, error: null };
                        return { data: rows, error: null };
                    }
                    return res;
                }
                if (state.op === 'insert') {
                    const res = await apiCall('insert_booking', 'POST', state.payload);
                    if (!res.error && res.data && res.data[0]) {
                        notifyAll('postgres_changes', 'clinic_bookings', 'INSERT', { new: res.data[0] });
                    }
                    return res;
                }
                if (state.op === 'update') {
                    const reqBody = {
                        id: state.eqFilters.id,
                        updates: state.payload,
                        require_null_lock: state.isNullFilters.includes('locked_by'),
                        eq_locked_by: state.eqFilters.locked_by || null
                    };
                    const res = await apiCall('update_booking', 'POST', reqBody);
                    if (!res.error && Array.isArray(res.data)) {
                        res.data.forEach(r => notifyAll('postgres_changes', 'clinic_bookings', 'UPDATE', { new: r }));
                    }
                    return res;
                }
                if (state.op === 'delete') {
                    const res = await apiCall('delete_all_bookings', 'POST', {});
                    if (!res.error) notifyAll('postgres_changes', 'clinic_bookings', 'DELETE', { old: {} });
                    return res;
                }
            }

            return { data: null, error: null };
        }

        return builder;
    }

    // Periodic polling every 3 seconds across LAN devices connected to IIS
    let lastSettingsHash = '';
    let lastBookingsHash = '';
    setInterval(async () => {
        try {
            const s = await apiCall('get_settings', 'GET');
            if (!s.error && s.data) {
                const h = JSON.stringify(s.data);
                if (lastSettingsHash && h !== lastSettingsHash) {
                    listeners.forEach(fn => {
                        try { fn({ type: 'postgres_changes', table: 'clinic_settings', eventName: 'UPDATE', payload: { new: s.data } }); } catch (e) {}
                    });
                }
                lastSettingsHash = h;
            }
        } catch (e) {}

        try {
            const b = await apiCall('get_bookings', 'GET');
            if (!b.error && Array.isArray(b.data)) {
                const h = JSON.stringify(b.data);
                if (lastBookingsHash && h !== lastBookingsHash) {
                    const prev = JSON.parse(lastBookingsHash);
                    const prevIds = new Set(prev.map(x => x.id));
                    const currIds = new Set(b.data.map(x => x.id));
                    b.data.forEach(row => {
                        if (!prevIds.has(row.id)) {
                            listeners.forEach(fn => { try { fn({ type: 'postgres_changes', table: 'clinic_bookings', eventName: 'INSERT', payload: { new: row } }); } catch (e) {} });
                        } else {
                            const oldRow = prev.find(x => x.id === row.id);
                            if (oldRow && JSON.stringify(oldRow) !== JSON.stringify(row)) {
                                listeners.forEach(fn => { try { fn({ type: 'postgres_changes', table: 'clinic_bookings', eventName: 'UPDATE', payload: { new: row } }); } catch (e) {} });
                            }
                        }
                    });
                    prev.forEach(oldRow => {
                        if (!currIds.has(oldRow.id)) {
                            listeners.forEach(fn => { try { fn({ type: 'postgres_changes', table: 'clinic_bookings', eventName: 'DELETE', payload: { old: oldRow } }); } catch (e) {} });
                        }
                    });
                }
                lastBookingsHash = h;
            }
        } catch (e) {}
    }, 3000);

    window.supabase = {
        createClient: function () {
            return {
                from: function (table) {
                    return createQueryBuilder(table);
                },
                channel: function () {
                    const subs = [];
                    const ch = {
                        on: function (type, filter, callback) {
                            subs.push({ type, filter, callback });
                            return ch;
                        },
                        subscribe: function (statusCb) {
                            listeners.push(function (msg) {
                                subs.forEach(s => {
                                    if (s.type === 'broadcast' && msg.type === 'broadcast') {
                                        if (!s.filter.event || s.filter.event === msg.eventName) {
                                            s.callback({ payload: msg.payload });
                                        }
                                    } else if (s.type === 'postgres_changes' && msg.type === 'postgres_changes') {
                                        if (s.filter.table === msg.table && (s.filter.event === '*' || s.filter.event === msg.eventName)) {
                                            s.callback(msg.payload);
                                        }
                                    }
                                });
                            });
                            if (typeof statusCb === 'function') {
                                setTimeout(() => statusCb('SUBSCRIBED'), 50);
                            }
                            return ch;
                        },
                        send: async function (msg) {
                            notifyAll('broadcast', '', msg.event, msg.payload);
                            return { error: null };
                        }
                    };
                    return ch;
                }
            };
        }
    };
})();
