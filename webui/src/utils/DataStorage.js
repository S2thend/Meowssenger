// order by timestamp desc
function fetchHistoryNamesByPage(page = 1, pageSize = 10, uid = 'local_user') {
    console.log('fetchHistoryNamesByPage called with:', { page, pageSize, uid });

    return new Promise((resolve, reject) => {
        try {
            const request = indexedDB.open('MeowssengerDB', 1);
            console.log('IndexedDB open request created');

            request.onupgradeneeded = e => {
                console.log('onupgradeneeded triggered');
                const db = e.target.result;
                if (!db.objectStoreNames.contains('chatHistory')) {
                    db.createObjectStore('chatHistory', { keyPath: 'id' });
                    console.log('Created chatHistory store');
                }
            };

            request.onsuccess = e => {
                console.log('onsuccess triggered');
                const db = e.target.result;
                console.log('DB object stores:', Array.from(db.objectStoreNames));

                try {
                    const tx = db.transaction(['chatHistory'], 'readonly');
                    const store = tx.objectStore('chatHistory');
                    const allRecords = [];

                    console.log('Opening cursor');
                    const cursorRequest = store.openCursor();

                    cursorRequest.onsuccess = event => {
                        const cursor = event.target.result;
                        if (cursor) {
                            console.log('Cursor found record:', cursor.value);
                            if (cursor.value.uid === uid || uid === 'local_user') {
                                allRecords.push({
                                    id: cursor.value.id,
                                    name: cursor.value.name || 'New Chat',
                                    title: cursor.value.messages?.[0]?.content?.substring(0, 30) || 'New Chat',
                                    date: cursor.value.messages?.[cursor.value.messages.length - 1]?.created_time
                                });
                            }
                            cursor.continue();
                        } else {
                            console.log(`Cursor complete, found ${allRecords.length} records`);
                            const start = (page - 1) * pageSize;
                            const result = allRecords.sort((a, b) => b.date - a.date).slice(start, start + pageSize);
                            console.log('Returning records:', result);
                            resolve(result);
                            db.close();
                        }
                    };

                    cursorRequest.onerror = event => {
                        console.error('Cursor error:', event.target.error);
                        db.close();
                        resolve([]);
                    };
                } catch (error) {
                    console.error('Transaction error:', error);
                    db.close();
                    resolve([]);
                }
            };

            request.onerror = e => {
                console.error('IndexedDB open error:', e.target.error);
                reject(e.target.error);
            };

        } catch (error) {
            console.error('Unexpected error in fetchHistoryNamesByPage:', error);
            reject(error);
        }
    });
}

function saveChatHistory(chatMessages, selectedChatId, historyName, userId = 'local_user') {

    return new Promise((resolve, reject) => {
        // Open (or create) the database
        const request = indexedDB.open('MeowssengerDB', 1);

        // Handle database setup/upgrade
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('chatHistory')) {
                db.createObjectStore('chatHistory', { keyPath: 'id' });
            }
        };

        request.onerror = (event) => {
            console.error('IndexedDB error:', event.target.error);
            reject(event.target.error);
        };

        request.onsuccess = (event) => {
            const db = event.target.result;
            const transaction = db.transaction(['chatHistory'], 'readwrite');
            const store = transaction.objectStore('chatHistory');

            const chatHistory = {
                id: selectedChatId,
                uid: userId,
                name: historyName,
                messages: chatMessages
            };

            store.put(chatHistory);

            transaction.oncomplete = () => {
                db.close();
                resolve(true);
            };
        };

    })
}

function getHistoryName(chatMessages) {
    //DEFAULT find the first user message
    const userMessage = chatMessages.find(message => message.type === 'user')
    if (userMessage) {
        return userMessage.content
    }
    return "New Chat"
}

function fetchHistoryById(id) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('MeowssengerDB', 1);
        request.onsuccess = e => {
            const db = e.target.result;
            const tx = db.transaction(['chatHistory'], 'readonly');
            const store = tx.objectStore('chatHistory');
            const getReq = store.get(id);
            getReq.onsuccess = () => resolve(getReq.result);
            getReq.onerror = reject;
            tx.oncomplete = () => db.close();
        };
        request.onerror = reject;
    });
}

function removeChatHistoryById(id) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('MeowssengerDB', 1);
        request.onsuccess = e => {
            const db = e.target.result;
            const tx = db.transaction(['chatHistory'], 'readwrite');
            const store = tx.objectStore('chatHistory');
            const deleteReq = store.delete(id);
            deleteReq.onsuccess = () => resolve(true);
            deleteReq.onerror = reject;
            tx.oncomplete = () => db.close();
        }
    })
}


export { fetchHistoryNamesByPage, saveChatHistory, getHistoryName, fetchHistoryById, removeChatHistoryById };