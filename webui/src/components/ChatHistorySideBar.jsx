import { useState, useRef, useEffect } from 'react'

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

function removeChatHistoryById(id) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('MeowssengerDB', 1);
        request.onsuccess = e => {
            const db = e.target.result;
            const tx = db.transaction(['chatHistory'], 'readwrite');
            const store = tx.objectStore('chatHistory');
            const getReq = store.get(id);
            getReq.onsuccess = () => resolve(getReq.result);
            getReq.onerror = reject;
            tx.oncomplete = () => db.close();
        }
    })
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

export default function ChatHistorySideBar({
    isSidebarOpen,
    setIsSidebarOpen,
    selectedChatId,
    setSelectedChatId,
    chatMessages,
    setChatMessages,
    chatHistory,
    setChatHistory
}) {


    const createNewChat = () => {

        if (chatMessages.length > 0 && selectedChatId) {
            saveChatHistory(chatMessages, selectedChatId, getHistoryName(chatMessages)).then(result => {
                console.log("saveChatHistory result", result)
                const newChat = {
                    id: crypto.randomUUID().replaceAll("-", ""),
                    name: `New conversation`,
                    date: Date.now()
                }
                setChatMessages([])
                setChatHistory([newChat, ...chatHistory])
                setSelectedChatId(newChat.id)
            })
        } else {
            const newChat = {
                id: crypto.randomUUID().replaceAll("-", ""),
                name: `New conversation`,
                date: Date.now()
            }
            setChatMessages([])
            setChatHistory([newChat, ...chatHistory])
            setSelectedChatId(newChat.id)
        }

    }

    const handleChatClick = (chatId) => {
        if (chatId === selectedChatId) {
            return
        }

        if (chatMessages.length > 0 && selectedChatId) {
            saveChatHistory(chatMessages, selectedChatId, getHistoryName(chatMessages)).then(result => {
                console.log("saveChatHistory result", result)
                //update history list
                fetchHistoryList()
                setSelectedChatId(chatId)
            })
        } else {
            fetchHistoryList()
            setSelectedChatId(chatId)
        }

    }


    const fetchHistoryList = async () => {
        const historyNames = await fetchHistoryNamesByPage()

        console.log(historyNames);

        // Sort histories by date in descending order (newest first) before updating state
        const sortedHistories = historyNames.sort((a, b) => b.date - a.date);
        setChatHistory(sortedHistories);
        return sortedHistories;
    };

    // Call fetchData oninit
    useEffect(() => {
        const historyList = fetchHistoryList();
        // if (historyList.length > 0) {
        //     selectChat(historyList[0].id)
        // }
    }, []);



    return (
        <>
            {/* Slim sidebar for large screens when collapsed */}
            <div className={`fixed inset-y-auto h-full lg:flex lg:static hidden flex-col items-center py-4 z-10
                ${!isSidebarOpen ? 'lg:w-12 lg:opacity-100' : 'w-0 opacity-0'}
                dark:bg-gray-800 dark:border-gray-700 bg-white border-gray-200 border-r shadow-md`}>
                <button
                    onClick={() => setIsSidebarOpen(true)}
                    className={`mb-4 p-2 rounded transition-colors dark:text-gray-200 dark:hover:bg-gray-700 text-gray-800 hover:bg-gray-100`}
                    title="Expand Sidebar"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                    </svg>
                </button>
                <button
                    onClick={createNewChat}
                    className={`p-2 rounded transition-colors dark:text-gray-200 dark:hover:bg-gray-700 text-gray-800 hover:bg-gray-100`}
                    title="New Chat"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                </button>
            </div>

            {/* Drawer toggle for small screens */}
            <button
                onClick={() => setIsSidebarOpen(true)}
                className={`fixed top-4 left-4 z-30 p-2 rounded-full lg:hidden block
                    ${isSidebarOpen ? 'hidden' : 'block'}
                    dark:bg-gray-700 dark:text-white bg-white text-gray-800 shadow`}
            >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
            </button>

            {/* Overlay for smaller screens when sidebar is open */}
            <div
                onClick={() => setIsSidebarOpen(false)}
                className={`fixed inset-0 bg-black/50 z-20 lg:hidden
                    ${isSidebarOpen ? 'opacity-100 visible' : 'opacity-0 invisible'} 
                    transition-opacity duration-300`}
            />

            {/* Main sidebar */}
            <div
                className={`fixed inset-y-0 lg:inset-y-auto lg:static h-full z-30 w-64
                    transform transition-all duration-300 ease-in-out
                    ${isSidebarOpen ? 'translate-x-0 opacity-100' : '-translate-x-full lg:opacity-0'}
                    ${isSidebarOpen ? 'lg:translate-x-0' : 'lg:-translate-x-64 lg:hidden'} 
                    dark:bg-gray-800 dark:border-gray-700 bg-white border-gray-200
                    border-r shadow-md`}
            >
                <div className={`p-4 border-b flex justify-between items-center dark:border-gray-700 dark:bg-gray-700 dark:text-white border-gray-200 bg-white text-black`}>
                    <h2 className={`text-lg font-semibold ${isSidebarOpen ? 'block' : 'hidden'}`}>Chat History</h2>
                    <div className="flex">
                        <button
                            onClick={createNewChat}
                            className={`p-1.5 rounded transition-colors mr-2 
                                ${isSidebarOpen ? 'block' : 'hidden'}
                                dark:bg-gray-600 dark:hover:bg-gray-500 dark:text-white bg-gray-100 hover:bg-gray-200 text-gray-800`}
                            title="New Chat"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                            </svg>
                        </button>
                        <button
                            onClick={() => setIsSidebarOpen(false)}
                            className={`p-1.5 rounded transition-colors 
                                dark:bg-gray-600 dark:hover:bg-gray-500 dark:text-white bg-gray-100 hover:bg-gray-200 text-gray-800`}
                            title="Hide Sidebar"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                            </svg>
                        </button>
                    </div>
                </div>
                <div className="overflow-y-auto h-[calc(100%-4rem)]">
                    {chatHistory.map((chat) => (
                        <div
                            key={chat.id}
                            onClick={() => handleChatClick(chat.id)}
                            className={`p-3 cursor-pointer transition-colors flex justify-between items-center 
                                dark:hover:bg-gray-700 dark:text-gray-200 
                                border-gray-100 hover:bg-gray-100 text-gray-800 
                                ${selectedChatId === chat.id ?
                                    'dark:bg-gray-700 bg-gray-100 border-l-4 dark:border-l-blue-500 border-l-pink-500 font-medium shadow-sm' :
                                    ''}`}
                        >
                            <div>
                                <div className="font-medium">{chat.name}</div>
                                <div className={`text-xs dark:text-gray-400 text-gray-500`}>
                                    {new Date(chat.date).toLocaleString()}
                                </div>
                            </div>
                            <button
                                onClick={(e) => deleteChat(chat.id, e)}
                                className={`p-1 rounded-full transition-colors opacity-60 hover:opacity-100 dark:hover:bg-gray-600 dark:text-gray-300 hover:bg-gray-200 text-gray-600`}
                                title="Delete Chat"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </>
    )
}