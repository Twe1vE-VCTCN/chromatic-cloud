function mirror(url)
    if url and url:find("github.com") and not url:find("gh%-proxy.com") and not url:find("codeload%.github%.com") then
        return "https://gh-proxy.com/" .. url
    end
end
