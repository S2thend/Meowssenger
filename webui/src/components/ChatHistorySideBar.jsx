import { useState, useRef, useEffect } from 'react'
// import {sendRequest} from '../../../core/requests_handler'
// import config from '../../../core/configs/pulse.confg'
// import CONSTANTS from '../../../core/configs/constants'

const config = {
    BASE_URL: "http://localhost:5556"
}

const sendRequest = () => { }

const CONSTANTS = {

}


export default function ChatHistorySideBar({ isSidebarOpen, setIsSidebarOpen, selectedChatId, setSelectedChatId, setChatMessages }) {

    const [chatHistory, setChatHistory] = useState([])

    const selectChat = (chatId) => {
        console.log(`Selected chat: ${chatId}`)
        setSelectedChatId(chatId)
        // Future implementation: load selected chat
        // Only fetch the history list if this is an existing chat
        // (i.e., don't fetch when selecting a newly created chat)
        const existingChat = chatHistory.find(chat => chat.id === chatId);
        if (existingChat) {
            fetchHistoryList()
        }
    }

    const createNewChat = () => {

        const newChat = {
            id: crypto.randomUUID().replaceAll("-", ""),
            name: `New conversation`,
            date: Date.now()
        }
        setChatMessages([])
        setChatHistory([newChat, ...chatHistory])
        selectChat(newChat.id)
    }

    const deleteChat = async (chatId, event) => {
        // Stop the click event from propagating to parent elements
        event.stopPropagation()

        // Get current username from auth context or local storage
        const username = localStorage.getItem('username') || 'default';

        try {

            // Create the query string - this works in browsers!
            const url = new URL(`${config.BASE_URL}/api/chatHistory`);
            url.searchParams.append('username', 'default');
            url.searchParams.append('historyId', chatId || "all");

            // Call the backend API to delete the chat history
            const response = await sendRequest(
                url.toString(),
                {
                    method: 'DELETE'
                },
                CONSTANTS.WEB
            );

            const result = await response.json();

            if (!result.success) {
                console.error('Failed to delete chat history:', result.error);
                return;
            }

            // Only update the UI if server deletion was successful
            // Filter out the chat to be deleted
            const updatedHistory = chatHistory.filter(chat => chat.id !== chatId)
            setChatHistory(updatedHistory)

            // If the deleted chat was selected, clear the selection
            if (selectedChatId === chatId) {
                //clear chat messages first
                setChatMessages([])
                if (updatedHistory.length > 0) {
                    selectChat(updatedHistory[0].id)
                } else {
                    //initialize new chat with new id
                    setSelectedChatId(crypto.randomUUID().replaceAll("-", ""))
                }
            }
        } catch (error) {
            console.error('Error deleting chat history:', error);
        }
    }
    // End of chat history sidebar additions

    const fetchHistoryData = async (id) => {
        try {
            // Create the query string - this works in browsers!
            const url = new URL(`${config.BASE_URL}/api/chatHistory`);
            url.searchParams.append('username', 'default');
            url.searchParams.append('historyId', id || "all");

            // const result = await sendRequest(
            //     url.toString(),
            //     {
            //         method: "GET"
            //     },
            //     CONSTANTS.WEB
            // );


            // const parsedData = await result.json();
            const parsedData = {
                messages: [
                    {
                        role: "bot",
                        content: "Hello! How can I help you today?",
                    }
                ]
            }
            console.log(parsedData);
            if (parsedData.success) {
                // Use the result to update your metrics state
                setChatMessages(parsedData.messages.map(
                    (message) => {
                        return {
                            type: message.role,
                            ...message
                        }
                    }
                ));
            }
        } catch (error) {
            console.error('Error fetching history data:', error);
        }
    };

    const fetchHistoryList = async () => {
        // Create the query string - this works in browsers!
        const url = new URL(`${config.BASE_URL}/api/chatHistorysByUsername`);
        url.searchParams.append('username', 'default');

        // const result = await sendRequest(
        //     url.toString(),
        //     {
        //         method: "GET"
        //     },
        //     CONSTANTS.WEB
        // );


        // const parsedData = await result.json();
        const parsedData = {
            histories: [
                {
                    id: "1",
                    name: "New Chat",
                    date: Date.now()
                }
            ]
        }
        console.log(parsedData);

        // Sort histories by date in descending order (newest first) before updating state
        const sortedHistories = parsedData.histories.sort((a, b) => b.date - a.date);
        setChatHistory(sortedHistories);
        return sortedHistories;
    };

    // Call fetchData oninit
    useEffect(() => {
        const historyList = fetchHistoryList();
        if (historyList.length > 0) {
            selectChat(historyList[0].id)
        }
    }, []);

    useEffect(() => {
        if (selectedChatId) {
            fetchHistoryData(selectedChatId);
        }
    }, [selectedChatId]);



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
                            onClick={() => selectChat(chat.id)}
                            className={`p-3 border-b cursor-pointer transition-colors flex justify-between items-center dark:border-gray-700 dark:hover:bg-gray-700 dark:text-gray-200 border-gray-100 hover:bg-gray-100 text-gray-800 ${selectedChatId === chat.id ? 'dark:bg-gray-700 bg-gray-100' : ''}`}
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