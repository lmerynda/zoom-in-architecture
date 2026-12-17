from rules import match
if __name__ == "__main__":
    matchers = [lambda x: x + 10]
    print([match(1) for match in matchers])
    print(match(2))
